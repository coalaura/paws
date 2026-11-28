const MinCropSize = 0.04;

export function fitCropAspect(crop, ratio) {
	if (!ratio) {
		return crop;
	}

	const width = Math.min(crop.width, ratio),
		height = width / ratio;

	return {
		x: Math.max(0, Math.min(1 - width, crop.x + (crop.width - width) / 2)),
		y: Math.max(0, Math.min(1 - height, crop.y + (crop.height - height) / 2)),
		width: width,
		height: height
	};
}

export function resizeCrop(start, handle, x, y, ratio = 0) {
	const west = handle.includes("w"),
		east = handle.includes("e"),
		north = handle.includes("n"),
		south = handle.includes("s"),
		horizontal = west || east,
		vertical = north || south,
		anchorX = west ? start.x + start.width : east ? start.x : start.x + start.width / 2,
		anchorY = north ? start.y + start.height : south ? start.y : start.y + start.height / 2,
		maxWidth = west ? anchorX : east ? 1 - anchorX : 2 * Math.min(anchorX, 1 - anchorX),
		maxHeight = north ? anchorY : south ? 1 - anchorY : 2 * Math.min(anchorY, 1 - anchorY);

	let width = horizontal ? Math.max(MinCropSize, west ? anchorX - x : x - anchorX) : start.width,
		height = vertical ? Math.max(MinCropSize, north ? anchorY - y : y - anchorY) : start.height;

	if (ratio) {
		// Use the axis with the larger change; side handles keep the opposite edge centered.
		const horizontalChange = Math.abs(width - start.width),
			verticalChange = Math.abs(height - start.height) * ratio;

		if (!horizontal || (vertical && verticalChange > horizontalChange)) {
			width = height * ratio;
		}

		width = Math.max(width, MinCropSize, MinCropSize * ratio);
		height = width / ratio;

		// Scale both dimensions together at image boundaries to preserve the ratio.
		const scale = Math.min(1, maxWidth / width, maxHeight / height);

		width *= scale;
		height *= scale;
	} else {
		width = Math.min(width, maxWidth);
		height = Math.min(height, maxHeight);
	}

	return {
		x: west ? anchorX - width : east ? anchorX : anchorX - width / 2,
		y: north ? anchorY - height : south ? anchorY : anchorY - height / 2,
		width: width,
		height: height
	};
}
