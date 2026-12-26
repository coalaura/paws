export const ImageAdjustmentKeys = ["brightness", "contrast", "temperature", "tint", "saturation", "exposure", "highlights", "shadows", "vibrance", "rotation", "flipX", "flipY", "straighten"];

export function imageAdjustments(source) {
	const result = {};

	for (const key of ImageAdjustmentKeys) {
		result[key] = source[key] || 0;
	}

	return result;
}

export function hasImageAdjustments(options) {
	return ImageAdjustmentKeys.some(key => Boolean(options[key]));
}

export function imageFrame(width, height, options = {}) {
	const rotation = ((options.rotation || 0) % 360 + 360) % 360,
		swapped = rotation === 90 || rotation === 270;

	return { width: swapped ? height : width, height: swapped ? width : height };
}

// Crop coordinates refer to the oriented frame. Straightening zooms just enough to fill it.
export function drawEditedImage(context, image, width, height, options = {}) {
	const sourceWidth = image.naturalWidth || image.width,
		sourceHeight = image.naturalHeight || image.height;

	context.save();

	applyImageTransform(context, sourceWidth, sourceHeight, width, height, options);
	context.drawImage(image, 0, 0, sourceWidth, sourceHeight);

	context.restore();
}

function applyImageTransform(context, sourceWidth, sourceHeight, width, height, options) {
	const frame = imageFrame(sourceWidth, sourceHeight, options),
		crop = options.crop || { x: 0, y: 0, width: 1, height: 1 },
		angle = (options.straighten || 0) * Math.PI / 180,
		cosine = Math.abs(Math.cos(angle)),
		sine = Math.abs(Math.sin(angle)),
		zoom = Math.max(cosine + sine * frame.height / frame.width, cosine + sine * frame.width / frame.height);

	context.scale(width / (frame.width * crop.width), height / (frame.height * crop.height));
	context.translate(frame.width * (0.5 - crop.x), frame.height * (0.5 - crop.y));
	context.rotate(angle);
	context.scale(zoom * (options.flipX ? -1 : 1), zoom * (options.flipY ? -1 : 1));
	context.rotate((options.rotation || 0) * Math.PI / 180);
	context.translate(-sourceWidth / 2, -sourceHeight / 2);
}

// The patch is disposable: feather its alpha before compositing onto the untouched original.
export function drawStitchedImage(canvas, original, patch, reference, feather, showGuides = false) {
	canvas.width = original.naturalWidth || original.width;
	canvas.height = original.naturalHeight || original.height;

	const { width, height } = canvas,
		context = canvas.getContext("2d"),
		frame = imageFrame(width, height, reference),
		crop = reference.crop,
		cropWidth = crop.width * frame.width,
		cropHeight = crop.height * frame.height,
		edge = Math.min(cropWidth, cropHeight) * feather / 100,
		angled = Boolean(reference.straighten);

	// Edges flush with the original frame have no seam to blend.
	const left = angled || crop.x > 0 ? edge : 0,
		top = angled || crop.y > 0 ? edge : 0,
		right = angled || crop.x + crop.width < 1 ? edge : 0,
		bottom = angled || crop.y + crop.height < 1 ? edge : 0;

	if (feather > 0) {
		const mask = patch.getContext("2d");

		mask.save();
		mask.globalCompositeOperation = "destination-in";

		featherAxis(mask, patch.width, 0, left / cropWidth, right / cropWidth);
		featherAxis(mask, 0, patch.height, top / cropHeight, bottom / cropHeight);

		mask.restore();
	}

	context.drawImage(original, 0, 0, width, height);
	context.save();

	// Invert the same mapping used to extract the crop, including orientation and straighten zoom.
	applyImageTransform(context, width, height, patch.width, patch.height, reference);

	context.setTransform(context.getTransform().inverse());
	context.drawImage(patch, 0, 0);

	if (showGuides) {
		// Work in crop pixels so the guide widths stay uniform even if the generation changed aspect ratio.
		context.scale(patch.width / cropWidth, patch.height / cropHeight);
		drawStitchGuides(context, cropWidth, cropHeight, left, top, right, bottom);
	}

	context.restore();
}

function drawStitchGuides(context, width, height, left, top, right, bottom) {
	const innerWidth = width - left - right,
		innerHeight = height - top - bottom,
		transform = context.getTransform(),
		unit = Math.max(1, Math.max(context.canvas.width, context.canvas.height) / 500) / Math.hypot(transform.a, transform.b);

	if (left || top || right || bottom) {
		context.beginPath();
		context.rect(0, 0, width, height);
		context.rect(left, top, innerWidth, innerHeight);
		context.fillStyle = "rgba(0, 235, 220, 0.35)";
		context.fill("evenodd");

		context.setLineDash([4 * unit, 3 * unit]);

		strokeGuide(context, left, top, innerWidth, innerHeight, unit);

		context.setLineDash([]);
	}

	strokeGuide(context, 0, 0, width, height, unit);
}

function strokeGuide(context, x, y, width, height, unit) {
	context.lineWidth = 2.5 * unit;
	context.strokeStyle = "#181926";
	context.strokeRect(x, y, width, height);
	context.lineWidth = unit;
	context.strokeStyle = "#72fff2";
	context.strokeRect(x, y, width, height);
}

function featherAxis(context, width, height, start, end) {
	if (!start && !end) {
		return;
	}

	const gradient = context.createLinearGradient(0, 0, width, height);

	if (start) {
		gradient.addColorStop(0, "transparent");
		gradient.addColorStop(start, "black");
	}

	if (end) {
		gradient.addColorStop(1 - end, "black");
		gradient.addColorStop(1, "transparent");
	}

	context.fillStyle = gradient;
	context.fillRect(0, 0, context.canvas.width, context.canvas.height);
}

export function adjustImageTones(context, width, height, options = {}) {
	const { brightness = 0, contrast = 0, temperature = 0, tint = 0, saturation = 0, exposure = 0, highlights = 0, shadows = 0, vibrance = 0 } = options;

	if (!brightness && !contrast && !temperature && !tint && !saturation && !exposure && !highlights && !shadows && !vibrance) {
		return;
	}

	const image = context.getImageData(0, 0, width, height),
		pixels = image.data,
		curve = new Uint8Array(768),
		strength = 8 * Math.max(0, contrast) / 100,
		endpoint = Math.tanh(strength / 2),
		redGamma = Math.pow(2, (-brightness - temperature * 0.35 - tint * 0.2) / 100),
		greenGamma = Math.pow(2, (-brightness + tint * 0.35) / 100),
		blueGamma = Math.pow(2, (-brightness + temperature * 0.35 - tint * 0.2) / 100),
		saturationScale = 1 + saturation / 100,
		exposureScale = Math.pow(2, exposure);

	for (let value = 0; value < 256; value++) {
		let input = value / 255;

		if (exposure) {
			const linear = input <= 0.04045 ? input / 12.92 : Math.pow((input + 0.055) / 1.055, 2.4),
				exposed = linear * exposureScale;

			input = Math.min(1, exposed <= 0.0031308 ? exposed * 12.92 : 1.055 * Math.pow(exposed, 1 / 2.4) - 0.055);
		}

		let tone = input;

		if (contrast > 0) {
			tone = (Math.tanh((input - 0.5) * strength) / endpoint + 1) / 2;
		} else if (contrast < 0) {
			tone = 0.5 + (input - 0.5) * (1 + contrast / 100);
		}

		// Smooth end-weighted curves keep shadow and highlight adjustments localized.
		tone += shadows / 100 * 2 * input * Math.pow(1 - input, 3) + highlights / 100 * 2 * Math.pow(input, 3) * (1 - input);
		tone = Math.min(1, Math.max(0, tone));

		// Channel curves shift midtones while keeping black and white endpoints intact.
		curve[value] = Math.round(255 * Math.pow(tone, redGamma));
		curve[value + 256] = Math.round(255 * Math.pow(tone, greenGamma));
		curve[value + 512] = Math.round(255 * Math.pow(tone, blueGamma));
	}

	for (let index = 0; index < pixels.length; index += 4) {
		const red = curve[pixels[index]],
			green = curve[pixels[index + 1] + 256],
			blue = curve[pixels[index + 2] + 512],
			luminance = red * 0.2126 + green * 0.7152 + blue * 0.0722,
			chroma = (Math.max(red, green, blue) - Math.min(red, green, blue)) / 255,
			colorScale = saturationScale * (1 + vibrance / 100 * (1 - chroma));

		pixels[index] = luminance + (red - luminance) * colorScale;
		pixels[index + 1] = luminance + (green - luminance) * colorScale;
		pixels[index + 2] = luminance + (blue - luminance) * colorScale;
	}

	context.putImageData(image, 0, 0);
}

export function renderEditedImage(canvas, image, options) {
	const crop = options.crop,
		frame = imageFrame(image.naturalWidth || image.width, image.naturalHeight || image.height, options),
		sourceWidth = Math.max(1, Math.round((crop?.width || 1) * frame.width)),
		sourceHeight = Math.max(1, Math.round((crop?.height || 1) * frame.height)),
		scale = options.max > 0 ? Math.min(1, options.max / Math.max(sourceWidth, sourceHeight)) : 1;

	canvas.width = Math.max(1, Math.round(sourceWidth * scale));
	canvas.height = Math.max(1, Math.round(sourceHeight * scale));

	const context = canvas.getContext("2d", { willReadFrequently: hasImageAdjustments(options) });

	drawEditedImage(context, image, canvas.width, canvas.height, options);
	adjustImageTones(context, canvas.width, canvas.height, options);
}

function createCanvas() {
	return typeof OffscreenCanvas === "function" ? new OffscreenCanvas(1, 1) : document.createElement("canvas");
}

export async function transformBlob(blob, options = {}) {
	let image = await decodeImage(blob),
		canvas;

	try {
		if (options.inspect) {
			return { width: image.width, height: image.height };
		}

		canvas = createCanvas();

		renderEditedImage(canvas, image, options);

		if (options.stitch) {
			// Release the generation before decoding the full-size reference.
			image.close?.();
			image = await decodeImage(options.stitchBlob);

			const patch = canvas;

			canvas = createCanvas();

			try {
				drawStitchedImage(canvas, image, patch, options.stitch.reference, options.stitch.feather);
			} finally {
				patch.width = 1;
				patch.height = 1;
			}
		}

		const result = await encodeCanvas(canvas, options.format || "image/png");

		return {
			blob: result,
			width: canvas.width,
			height: canvas.height
		};
	} finally {
		image.close?.();

		if (canvas) {
			canvas.width = 1;
			canvas.height = 1;
		}
	}
}

async function decodeImage(blob) {
	if (typeof createImageBitmap === "function") {
		try {
			return await createImageBitmap(blob);
		} catch (error) {
			if (typeof Image !== "function") {
				throw error;
			}
		}
	}

	const image = new Image(),
		url = URL.createObjectURL(blob);

	try {
		image.src = url;

		await image.decode();

		return image;
	} finally {
		URL.revokeObjectURL(url);
	}
}

function encodeCanvas(canvas, type) {
	if (canvas.convertToBlob) {
		return canvas.convertToBlob({
			type: type,
			quality: 0.92
		});
	}

	return new Promise((resolve, reject) => {
		canvas.toBlob(blob => {
			if (blob) {
				resolve(blob);
			} else {
				reject(new Error("Image encoding failed"));
			}
		}, type, 0.92);
	});
}
