const statusMessages = {
	401: "Sign in again to continue.",
	403: "You don't have permission to make this request.",
	408: "The request timed out. Try again.",
	413: "Request too large. Shorten the prompt or use fewer or smaller reference images.",
	429: "Too many requests. Wait a moment and try again.",
	500: "The server encountered an error. Try again later.",
	502: "The gateway received an invalid response. Try again later.",
	503: "The service is temporarily unavailable. Try again later.",
	504: "The gateway timed out waiting for a response. Try again later.",
};

export function errorMessage(error, fallback = "Something went wrong. Please try again.") {
	if (error?.name === "QuotaExceededError") {
		return "Browser storage is full. Free up space and try again.";
	}

	const nested = error?.error,
		detail = (typeof nested === "string" ? nested : nested?.message) || error?.message || error?.detail || error;

	if (typeof detail !== "string") {
		return fallback;
	}

	const message = detail.trim().replace(/^stream\.(start|receive):\s*/, "");

	if (message === "Invalid string length") {
		return "The content is too large for this browser. Try fewer or smaller images.";
	}

	if (!message || message.startsWith("<")) {
		return fallback;
	}

	return message.length > 1000 ? `${message.slice(0, 1000)}...` : message;
}

export class NetworkError extends Error {}

export function networkError(error, signal, reading = false) {
	signal?.throwIfAborted();

	if (error?.name === "AbortError") {
		return error;
	}

	if (error?.name === "TimeoutError") {
		return new Error("The request timed out. Try again.");
	}

	if (globalThis.navigator?.onLine === false) {
		return new NetworkError("You appear to be offline. Reconnect and try again.");
	}

	const reason = reading ? "The connection was lost while receiving the response." : "Could not reach the server.";

	return new NetworkError(`Network error: ${reason} Check your connection and try again.`, { cause: error });
}

export function sizeErrorMessage(detail) {
	if (!detail) {
		return statusMessages[413];
	}

	if (/shorten|reduce|smaller/i.test(detail)) {
		return detail;
	}

	return `${detail} Shorten the prompt or use fewer or smaller reference images.`;
}

export async function responseError(response, signal) {
	let detail = "";

	// Proxies may send plain text, an HTML error page, or no body at all.
	try {
		const body = (await response.text()).trim();

		if (/^[{\["]/.test(body)) {
			detail = errorMessage(JSON.parse(body), "");
		} else {
			detail = errorMessage(body, "");
		}
	} catch {
		signal?.throwIfAborted();
	}

	if (response.ok) {
		return new Error(detail || "The server did not return an image stream. Try again.");
	}

	const status = response.status;

	if (status === 413) {
		detail = sizeErrorMessage(detail);
	} else if (status === 401 && detail === "unauthorized") {
		detail = "Your session has expired. Reload the page to sign in again.";
	}

	const message = detail || statusMessages[status] || response.statusText || "Request failed.";

	return new Error(`${message} (HTTP ${status})`);
}

export async function request(url, options) {
	let response;

	try {
		response = await fetch(url, options);
	} catch (error) {
		throw networkError(error, options?.signal);
	}

	if (!response.ok) {
		throw await responseError(response, options?.signal);
	}

	return response;
}

export async function requestJSON(url, options) {
	const response = await request(url, options);

	let data;

	try {
		data = await response.json();
	} catch (error) {
		if (!(error instanceof SyntaxError)) {
			throw networkError(error, options?.signal, true);
		}
	}

	if (!data || typeof data !== "object" || Array.isArray(data)) {
		throw new Error("The server returned an invalid response. Try again.");
	}

	if (data.error) {
		throw new Error(errorMessage(data));
	}

	return data;
}
