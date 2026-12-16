import { unpack } from "msgpackr";
import { errorMessage, NetworkError, networkError, request, responseError, sizeErrorMessage } from "./request.js";

const ChunkTypes = ["start", "image", "error", "end", "alive", "usage"],
	MaxFrameLength = 64 * 1024 * 1024,
	ImageTooLarge = "The generated image is too large for the 64 MiB stream limit. Try a lower output resolution.";

export class GenerationError extends Error {}

function generationError(data) {
	const message = errorMessage(data, "The image provider failed without giving a reason. Try again.");

	if (message === "image exceeds frame size limit" || message === "image frame exceeds size limit") {
		return new GenerationError(ImageTooLarge);
	}

	if (message === "no content returned") {
		return new GenerationError("The provider returned no image. Try a different prompt or model.");
	}

	if (/(?:^|code |http[: ]+|status[: ]+)413\b|(?:request|payload|content) (?:entity )?too large/i.test(message)) {
		return new Error(sizeErrorMessage(message));
	}

	if (/context deadline exceeded|i\/o timeout|Client\.Timeout/.test(message)) {
		return new Error("The image provider timed out. Try again later.");
	}

	// OpeningRouter's HttpError and Go transport errors can arrive inside a successful stream.
	if (/^http:|^(?:Post|Get) "|\b(?:http|status|code)[: ]+[45]\d{2}\b/i.test(message)) {
		return new Error(message);
	}

	if (/\b(?:network error|connection (?:reset|refused|closed)|timeout|timed out|EOF)\b/i.test(message)) {
		return new Error(message);
	}

	return new GenerationError(message);
}

class FrameParser {
	constructor() {
		this.header = new Uint8Array(5);
		this.headerUsed = 0;
		this.payload = null;
		this.payloadUsed = 0;
	}

	async push(bytes, callback, signal) {
		let offset = 0;

		while (offset < bytes.length) {
			signal?.throwIfAborted();

			if (this.headerUsed < 5) {
				const length = Math.min(5 - this.headerUsed, bytes.length - offset);

				this.header.set(bytes.subarray(offset, offset + length), this.headerUsed);
				this.headerUsed += length;

				offset += length;

				if (this.headerUsed < 5) {
					continue;
				}

				const size = new DataView(this.header.buffer).getUint32(1, true);

				if (!ChunkTypes[this.header[0]]) {
					throw new Error("The server sent an unrecognized image stream. Reload the page and try again.");
				}

				if (size > MaxFrameLength) {
					throw new Error(ImageTooLarge);
				}

				this.payload = new Uint8Array(size);
			}

			const length = Math.min(this.payload.length - this.payloadUsed, bytes.length - offset);

			this.payload.set(bytes.subarray(offset, offset + length), this.payloadUsed);
			this.payloadUsed += length;

			offset += length;

			if (this.payloadUsed === this.payload.length) {
				const type = ChunkTypes[this.header[0]];

				let data;

				try {
					data = this.payload.length ? unpack(this.payload) : null;
				} catch {
					throw new Error("The image stream contained unreadable data. Try again.");
				}

				this.headerUsed = 0;
				this.payloadUsed = 0;
				this.payload = null;

				if (type !== "alive") {
					await callback({
						type: type,
						data: data
					});
				}
			}
		}
	}

	finish() {
		if (this.headerUsed || this.payload) {
			throw new NetworkError("The connection closed before all image data arrived. Try again.");
		}
	}
}

export async function stream(url, options, callback) {
	const signal = options.signal,
		response = await request(url, options);

	// Request bodies may contain transient base64. Do not retain them while reading the response.
	options = null;

	const contentType = response.headers.get("Content-Type")?.split(";")[0];

	if (!response.body || (contentType && contentType !== "application/x-paws-stream")) {
		throw await responseError(response, signal);
	}

	const reader = response.body.getReader(),
		parser = new FrameParser();

	let ended = false;

	try {
		while (true) {
			const { value, done } = await reader.read().catch(error => {
				throw networkError(error, signal, true);
			});

			if (done) {
				break;
			}

			await parser.push(value, async chunk => {
				if (ended) {
					throw new Error("The server sent unexpected data after the image stream ended.");
				}

				if (chunk.type === "error") {
					throw generationError(chunk.data);
				}

				ended = chunk.type === "end";

				await callback(chunk);
			}, signal);
		}

		parser.finish();

		if (!ended) {
			throw new NetworkError("The image stream ended before generation finished. Try again.");
		}
	} finally {
		await reader.cancel().catch(() => { });

		reader.releaseLock();
	}
}
