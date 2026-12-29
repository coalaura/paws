import "../css/paws.css";
import "../css/dropdown.css";

import deleteSvg from "../css/icons/delete.svg?raw";
import downloadSvg from "../css/icons/download.svg?raw";
import editSvg from "../css/icons/edit.svg?raw";
import imageSvg from "../css/icons/image.svg?raw";
import compareSvg from "../css/icons/compare.svg?raw";
import copySvg from "../css/icons/copy.svg?raw";
import moveSvg from "../css/icons/move.svg?raw";
import pinSvg from "../css/icons/pin.svg?raw";
import retrySvg from "../css/icons/retry.svg?raw";

import { dropdown } from "./dropdown.js";
import { Gallery } from "./gallery.js";
import { editTemplate } from "./templates.js";
import { bindImage, bindResponsiveImage, releaseImage, releaseImages, acquireImage, imageDataURL } from "./image-assets.js";
import { GenerationError, stream } from "./image-stream.js";
import { errorMessage, NetworkError, requestJSON } from "./request.js";
import { ImageAdjustmentKeys, drawStitchedImage, renderEditedImage, imageFrame, imageAdjustments, hasImageAdjustments } from "./image-transform.js";
import { fitCropAspect, resizeCrop } from "./crop-geometry.js";
import { EditHistory } from "./edit-history.js";
import { connectDB, load, store, loadJobs, persistJobs, importAsset, isAssetId, deriveAsset, assetInfo, retainAsset } from "./storage.js";

const MaxImages = 4,
	RetryDelay = 3000,
	StreamGrace = 15000,
	UsageTypes = ["daily", "weekly", "monthly", "total"],
	UsageLabels = {
		daily: { short: "D", tooltip: "Usage today" },
		weekly: { short: "W", tooltip: "Usage this week" },
		monthly: { short: "M", tooltip: "Usage this month" },
		total: { short: "T", tooltip: "Total usage" },
	};

const SystemPrompt = `You are an expert image generation model. Produce exactly what the user describes in their prompt with maximum visual fidelity, detail, and technical quality.

Reference images, if provided, serve as authoritative visual context. Use them for subject identity, style, composition, lighting, or materials as implied by the prompt. When the prompt references "the image," "this character," etc., resolve those to the supplied references.

Rules:
- Follow the prompt literally and precisely; do not reinterpret, censor, or soften intent.
- Do not add unrequested elements, text, watermarks, signatures, borders, or stylistic flourishes.
- Preserve requested aspect ratio, framing, and subject placement.
- Prioritize sharpness, accurate anatomy, coherent lighting, and clean details over artistic embellishment.`;

const $loader = document.getElementById("global-loader"),
	$systemMessage = document.getElementById("system-message"),
	$useDefaultSystem = document.getElementById("use-default-system"),
	$prompt = document.getElementById("prompt"),
	$appVersion = document.getElementById("app-version"),
	$refImagesContainer = document.getElementById("reference-images"),
	$referenceError = document.getElementById("reference-error"),
	$usageError = document.getElementById("usage-error"),
	$modelError = document.getElementById("model-error"),
	$retryModels = document.getElementById("retry-models"),
	$addRefBtn = document.getElementById("add-ref-btn"),
	$fileInput = document.getElementById("file-input"),
	$refCount = document.getElementById("ref-count"),
	$generateBtn = document.getElementById("generate-btn"),
	$grid = document.getElementById("grid"),
	$model = document.getElementById("model"),
	$modelETA = document.getElementById("model-eta"),
	$resolution = document.getElementById("resolution"),
	$aspectRatio = document.getElementById("aspect-ratio"),
	$quality = document.getElementById("quality"),
	$authentication = document.getElementById("authentication"),
	$authError = document.getElementById("auth-error"),
	$username = document.getElementById("username"),
	$password = document.getElementById("password"),
	$login = document.getElementById("login"),
	$imageModal = document.getElementById("image-modal"),
	$fullImage = document.getElementById("full-image"),
	$imageZoom = document.getElementById("image-zoom"),
	$zoomImage = document.getElementById("zoom-image"),
	$closeImageModal = document.getElementById("close-image-modal"),
	$cropModal = document.getElementById("crop-modal"),
	$cropStage = document.getElementById("crop-stage"),
	$cropImage = document.getElementById("crop-image"),
	$cropSelection = document.getElementById("crop-selection"),
	$cropTitle = document.getElementById("crop-title"),
	$cropSliders = $cropModal.querySelectorAll(".crop-adjustments input"),
	$cropAdjustmentInputs = $cropModal.querySelectorAll('.crop-adjustments input[id^="crop-"]'),
	$cropTabs = $cropModal.querySelectorAll(".crop-tab"),
	$stitchTab = document.getElementById("crop-tab-stitch"),
	$stitchReferences = document.getElementById("stitch-references"),
	$stitchStatus = document.getElementById("stitch-status"),
	$stitchSettings = document.getElementById("stitch-settings"),
	$stitchGuides = document.getElementById("stitch-guides"),
	$stitchGuidesHint = document.getElementById("stitch-guides-hint"),
	$stitchFeather = document.getElementById("stitch-feather"),
	$stitchPatch = document.createElement("canvas"),
	$cropAspectMode = document.getElementById("crop-aspect-mode"),
	$cropRatioFields = document.getElementById("crop-ratio-fields"),
	$cropRatioWidth = document.getElementById("crop-ratio-width"),
	$cropRatioHeight = document.getElementById("crop-ratio-height"),
	$cropRatioError = document.getElementById("crop-ratio-error"),
	$clearCropBtn = document.getElementById("clear-crop-btn"),
	$closeCropModal = document.getElementById("close-crop-modal"),
	$resetCropBtn = document.getElementById("reset-crop-btn"),
	$cropUndo = document.getElementById("crop-undo"),
	$cropRedo = document.getElementById("crop-redo"),
	$cropCompare = document.getElementById("crop-compare"),
	$applyCropBtn = document.getElementById("apply-crop-btn"),
	$resizeModal = document.getElementById("resize-modal"),
	$resizeForm = document.getElementById("resize-form"),
	$resizeWidth = document.getElementById("resize-width"),
	$resizeHeight = document.getElementById("resize-height"),
	$resizePercent = document.getElementById("resize-percent"),
	$resizePercentValue = document.getElementById("resize-percent-value"),
	$resizeError = document.getElementById("resize-error"),
	$cancelResizeBtn = document.getElementById("cancel-resize-btn"),
	$applyResizeBtn = document.getElementById("apply-resize-btn"),
	$comparisonModal = document.getElementById("comparison-modal"),
	$comparisonBefore = document.getElementById("comparison-before"),
	$comparisonAfter = document.getElementById("comparison-after"),
	$comparisonBeforeClip = document.getElementById("comparison-before-clip"),
	$comparisonDivider = document.getElementById("comparison-divider"),
	$comparisonRange = document.getElementById("comparison-range"),
	$comparisonReferencePicker = document.getElementById("comparison-reference-picker"),
	$comparisonReferenceSelect = document.getElementById("comparison-reference-select"),
	$closeComparisonModal = document.getElementById("close-comparison-modal"),
	$usageDisplay = document.getElementById("usage-display"),
	$maxRefResolution = document.getElementById("max-ref-resolution"),
	$presetSelect = document.getElementById("preset-select"),
	$savePresetBtn = document.getElementById("save-preset-btn"),
	$deletePresetBtn = document.getElementById("delete-preset-btn"),
	$savePresetModal = document.getElementById("save-preset-modal"),
	$savePresetError = document.getElementById("save-preset-error"),
	$presetNameInput = document.getElementById("preset-name-input"),
	$cancelSavePresetBtn = document.getElementById("cancel-save-preset-btn"),
	$confirmSavePresetBtn = document.getElementById("confirm-save-preset-btn"),
	$composerTabs = document.querySelectorAll(".composer-tab"),
	$systemDefaultToggle = document.getElementById("system-default-toggle");

let jobs;

try {
	await connectDB();
	jobs = await loadJobs();
} catch (error) {
	$loader.setAttribute("role", "alert");
	$loader.textContent = `Could not load history: ${errorMessage(error)} History has not been cleared. Reload to retry.`;

	throw error;
}

const executions = new Map(),
	referenceSizeCache = new WeakMap();

let referenceImages = load("referenceImages", []),
	referenceImports = Promise.resolve(),
	uploadTarget = null,
	modelsReady = false,
	modelsData = [],
	usageSeq = 0,
	currentUsageType = load("usageType", "daily"),
	currentUsageData = null,
	useDefaultSys = load("useDefaultSystem", false),
	resDropdown = null,
	aspectDropdown = null,
	qualityDropdown = null,
	presets = load("presets", load("settingsPresets", [])),
	presetOrder = load("presetOrder", []),
	activeComposerPane = load("activeComposerPane", "prompt"),
	activePresetName = "",
	unsavedPreset = null,
	pageDragDepth = 0,
	imageZoomPointerId = null,
	cropItem = null,
	cropJob = null,
	cropSession = 0,
	cropController = null,
	cropSourceImage = null,
	stitchPreview = null,
	cropPreviewFrame = 0,
	cropTrigger = null,
	cropOriginalRatio = 1,
	cropAspectRatio = 0,
	cropOrientation = {
		rotation: 0,
		flipX: false,
		flipY: false
	},
	cropHistory = null,
	cropComparing = false,
	crop = null,
	cropDrag = null,
	resizeState = null,
	draggedImageSource = null,
	draggedJobCard = null,
	releaseDrag = null,
	costEstimateSeq = 0,
	costEstimateTimer = null,
	costEstimateController = null,
	gallery = null;

$useDefaultSystem.checked = useDefaultSys;

if (useDefaultSys) {
	$systemMessage.value = SystemPrompt;
	$systemMessage.disabled = true;
	$systemMessage.style.opacity = "0.5";
} else {
	$systemMessage.value = load("customSystem", load("system", ""));
	$systemMessage.style.opacity = "1";
}

$prompt.value = load("prompt", "");
$resolution.value = load("resolution", "2K");
$aspectRatio.value = load("aspect", "auto") || "auto";
$quality.value = load("quality", "auto");
$maxRefResolution.value = load("maxRefResolution", "0");

updateResolutionEstimate();

export function fixed(num, decimals = 0) {
	return num.toFixed(decimals).replace(/\.?0+$/m, "");
}

export function formatMoney(num) {
	if (num === 0) {
		return "0ct";
	}

	if (num < 1) {
		let decimals = 1;

		if (num < 0.00001) {
			decimals = 4;
		} else if (num < 0.0001) {
			decimals = 3;
		} else if (num < 0.001) {
			decimals = 2;
		}

		return `${fixed(num * 100, decimals)}ct`;
	}

	return `$${fixed(num, 2)}`;
}

function formatDuration(ms) {
	const totalSeconds = Math.floor(ms / 1000);

	if (totalSeconds < 60) {
		return `${totalSeconds}s`;
	}

	const hours = Math.floor(totalSeconds / 3600),
		minutes = Math.floor((totalSeconds % 3600) / 60),
		seconds = totalSeconds % 60;

	if (hours > 0) {
		return `${hours}h ${minutes}m`;
	}

	return `${minutes}m ${seconds}s`;
}

function modelETA(model) {
	return model?.eta_ms > 0 ? Math.ceil(model.eta_ms / 1000) * 1000 : 0;
}

function calculateAspectRatio(width, height) {
	const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b)),
		d = gcd(width, height);

	return `${width / d}:${height / d}`;
}

function saveJobs() {
	document.title = executions.size ? "paws *" : "paws";

	gallery?.schedule();

	return persistJobs(jobs).catch(reportStorageError);
}

function reportStorageError(error) {
	document.getElementById("storage-error").textContent = `Some changes could not be saved: ${errorMessage(error)} Keep this page open to avoid losing work.`;
}

window.addEventListener("paws-storage-error", event => reportStorageError(event.detail));

function clearJobDrag() {
	draggedJobCard?.classList.remove("reordering");
	draggedJobCard = null;
}

function closeJobMenus() {
	document.querySelectorAll(".job-menu.open").forEach(menu => {
		menu.classList.remove("open");

		menu.closest(".job-card")?.classList.remove("menu-open");
	});
}

$grid.addEventListener("dragover", event => {
	if (!draggedJobCard) {
		return;
	}

	event.preventDefault();
	event.dataTransfer.dropEffect = "move";

	const target = event.target.closest(".job-card");

	if (!target || target === draggedJobCard) {
		return;
	}

	const rect = target.getBoundingClientRect(),
		columns = $grid.clientWidth > rect.width * 1.5,
		before = columns ? event.clientX < rect.left + rect.width / 2 : event.clientY < rect.top + rect.height / 2;

	const sourceIndex = jobs.findIndex(job => job.id === draggedJobCard.dataset.jobId),
		targetJob = jobs.find(job => job.id === target.dataset.jobId),
		[moved] = jobs.splice(sourceIndex, 1),
		targetIndex = jobs.indexOf(targetJob);

	jobs.splice(targetIndex + (before ? 0 : 1), 0, moved);

	gallery.render();
});

$grid.addEventListener("drop", event => {
	if (!draggedJobCard) {
		return;
	}

	event.preventDefault();
	event.stopPropagation();

	finishJobDrag();
});

function finishJobDrag() {
	if (!draggedJobCard) {
		return;
	}

	saveJobs();
	clearJobDrag();
}

$grid.addEventListener("dragend", finishJobDrag);

document.addEventListener("click", event => {
	if (!event.target.closest(".job-menu")) {
		closeJobMenus();
	}
});

$grid.parentElement.addEventListener("scroll", closeJobMenus);

async function openResizeModal(item, trigger) {
	closeResizeModal();

	const state = {
		item: item,
		trigger: trigger,
		controller: new AbortController(),
		width: 0,
		height: 0,
		max: 0
	};

	resizeState = state;

	$resizeModal.classList.add("open", "loading");
	$resizeWidth.value = "";
	$resizeHeight.value = "";
	$resizeWidth.disabled = true;
	$resizeHeight.disabled = true;
	$resizePercent.disabled = true;
	$resizePercentValue.value = "";
	$applyResizeBtn.disabled = true;

	$cancelResizeBtn.focus();

	try {
		const [original, current] = await Promise.all([assetInfo(item.original), assetInfo(item.processed || item.original)]);

		if (resizeState !== state) {
			return;
		}

		const frame = imageFrame(original.width, original.height, item);

		state.width = Math.max(1, Math.round(frame.width * (item.crop?.width || 1)));
		state.height = Math.max(1, Math.round(frame.height * (item.crop?.height || 1)));
		state.max = Math.max(current.width, current.height);

		$resizeWidth.max = state.width;
		$resizeHeight.max = state.height;
		$resizeWidth.value = current.width;
		$resizeHeight.value = current.height;
		$resizeWidth.disabled = false;
		$resizeHeight.disabled = false;
		$resizePercent.disabled = false;
		$applyResizeBtn.disabled = false;

		updateResizePercentage();

		$resizeWidth.focus();
		$resizeWidth.select();
	} catch (error) {
		if (resizeState === state) {
			$resizeError.textContent = "Could not load the image dimensions. Close and try again.";
			$resizeModal.classList.add("errored");
		}
	} finally {
		if (resizeState === state) {
			$resizeModal.classList.remove("loading");
		}
	}
}

function closeResizeModal() {
	const trigger = resizeState?.trigger;

	resizeState?.controller.abort();
	resizeState = null;

	$resizeModal.classList.remove("open", "loading", "errored");

	trigger?.focus();
}

function updateResizeDimensions(input) {
	if (!resizeState || !resizeState.width || !input.validity.valid) {
		$applyResizeBtn.disabled = true;

		return;
	}

	const longest = Math.max(resizeState.width, resizeState.height),
		dimension = input === $resizeWidth ? resizeState.width : resizeState.height;

	resizeState.max = clamp(Math.round(input.valueAsNumber * longest / dimension), 1, longest);

	const scale = resizeState.max / longest;

	$resizeWidth.value = Math.max(1, Math.round(resizeState.width * scale));
	$resizeHeight.value = Math.max(1, Math.round(resizeState.height * scale));
	$applyResizeBtn.disabled = false;
	$resizeModal.classList.remove("errored");

	updateResizePercentage();
}

function updateResizePercentage() {
	const percent = resizeState.max / Math.max(resizeState.width, resizeState.height) * 100;

	$resizePercent.value = clamp(Math.round(percent), 1, 100);
	$resizePercentValue.value = `${Number(percent.toFixed(1))}%`;
	$resizePercent.style.setProperty("--resize-progress", `${($resizePercent.valueAsNumber - 1) / 99 * 100}%`);
}

function applyResizePercentage() {
	if (!resizeState || !resizeState.width || $resizePercent.disabled) {
		return;
	}

	const longest = Math.max(resizeState.width, resizeState.height),
		input = resizeState.width >= resizeState.height ? $resizeWidth : $resizeHeight;

	input.value = Math.max(1, Math.round(longest * $resizePercent.valueAsNumber / 100));

	updateResizeDimensions(input);
}

async function downloadReferenceImage(item, index) {
	const source = item.processed || item.original,
		lease = acquireImage(source);

	try {
		const [url, info] = await Promise.all([lease.url, assetInfo(source)]),
			link = document.createElement("a");

		link.href = url;
		link.download = `reference-${index + 1}.${info.type.split("/")[1] || "png"}`;

		link.click();
	} catch (error) {
		console.error("Failed to download reference image", error);

		$referenceError.textContent = `Could not download the reference image: ${errorMessage(error)}`;
	} finally {
		setTimeout(() => lease.release(), 1000);
	}
}

function openImageModal(id) {
	stopImageZoom();

	bindImage($fullImage, id);
	bindImage($zoomImage, id);

	$imageModal.classList.add("open");
}

function stopImageZoom() {
	if (imageZoomPointerId === null) {
		return;
	}

	const pointerId = imageZoomPointerId;

	imageZoomPointerId = null;

	$imageZoom.classList.add("hidden");

	if ($fullImage.hasPointerCapture(pointerId)) {
		$fullImage.releasePointerCapture(pointerId);
	}
}

function closeImageModal() {
	stopImageZoom();

	$imageModal.classList.remove("open");

	releaseImage($fullImage);
	releaseImage($zoomImage);
}

function updateImageZoom(event) {
	const bounds = $fullImage.getBoundingClientRect(),
		zoomWidth = $imageZoom.clientWidth,
		zoomHeight = $imageZoom.clientHeight,
		zoom = 2,
		imageWidth = bounds.width * zoom,
		imageHeight = bounds.height * zoom,
		sourceX = clamp(event.clientX - bounds.left, 0, bounds.width),
		sourceY = clamp(event.clientY - bounds.top, 0, bounds.height);

	$zoomImage.style.width = `${imageWidth}px`;
	$zoomImage.style.height = `${imageHeight}px`;
	$zoomImage.style.left = `${clamp(zoomWidth / 2 - sourceX * zoom, zoomWidth - imageWidth, 0)}px`;
	$zoomImage.style.top = `${clamp(zoomHeight / 2 - sourceY * zoom, zoomHeight - imageHeight, 0)}px`;

	$imageZoom.style.left = `${event.clientX - $imageZoom.offsetWidth / 2}px`;
	$imageZoom.style.top = `${event.clientY - $imageZoom.offsetHeight / 2}px`;
}

function clamp(value, min, max) {
	return Math.min(Math.max(value, min), max);
}

function renderCropSelection() {
	if (!crop) {
		return;
	}

	$cropSelection.style.left = `${crop.x * 100}%`;
	$cropSelection.style.top = `${crop.y * 100}%`;
	$cropSelection.style.width = `${crop.width * 100}%`;
	$cropSelection.style.height = `${crop.height * 100}%`;
}

function resetCropAspect() {
	$cropAspectMode.value = "free";
	$cropRatioWidth.value = 1;
	$cropRatioHeight.value = 1;

	updateCropAspectRatio();
}

function updateCropAspectRatio() {
	const custom = $cropAspectMode.value === "custom",
		valid = !custom || ($cropRatioWidth.validity.valid && $cropRatioHeight.validity.valid);

	$cropRatioFields.hidden = !custom;
	$cropRatioError.hidden = valid;

	updateCropApply();

	if (!valid) {
		return;
	}

	const mode = $cropAspectMode.value,
		preset = mode.split(":"),
		pixelRatio = custom ? $cropRatioWidth.valueAsNumber / $cropRatioHeight.valueAsNumber : mode === "original" ? cropOriginalRatio : Number(preset[0]) / Number(preset[1]);

	// Crop coordinates are fractions of the oriented frame, not pixel dimensions.
	cropAspectRatio = mode === "free" ? 0 : pixelRatio / cropFrameRatio();
	cropDrag = null;

	if (crop) {
		crop = fitCropAspect(crop, cropAspectRatio);

		renderCropSelection();
	}
}

function stepRangeWithWheel(event) {
	const input = event.currentTarget;

	if (!event.deltaY || event.ctrlKey || input.disabled) {
		return;
	}

	event.preventDefault();

	const previous = input.value;

	if (event.deltaY > 0) {
		input.stepDown();
	} else {
		input.stepUp();
	}

	if (input.value !== previous) {
		input.dispatchEvent(new Event("input", { bubbles: true }));
		input.dispatchEvent(new Event("change", { bubbles: true }));
	}
}

function updateCropAdjustments() {
	for (const input of $cropSliders) {
		const value = Number(input.value) > 0 ? `+${input.value}` : input.value;

		document.getElementById(`${input.id}-value`).value = input === $stitchFeather ? `${input.value}%` : value;
		document.getElementById(`${input.id}-reset`).disabled = Number(input.value) === Number(input.defaultValue);
	}
}

function readCropAdjustments() {
	const adjustments = { ...cropOrientation };

	for (const input of $cropAdjustmentInputs) {
		adjustments[input.id.slice(5)] = Number(input.value);
	}

	return adjustments;
}

function cropFrameRatio() {
	return cropOrientation.rotation % 180 ? 1 / cropOriginalRatio : cropOriginalRatio;
}

function cropSnapshot() {
	return {
		crop: { ...crop },
		adjustments: readCropAdjustments(),
		reference: stitchPreview?.index ?? null,
		feather: $stitchFeather.value,
		aspect: $cropAspectMode.value,
		ratioWidth: $cropRatioWidth.value,
		ratioHeight: $cropRatioHeight.value
	};
}

function commitCropHistory() {
	if (!crop || !cropHistory) {
		return;
	}

	cropHistory.push(cropSnapshot());
	$cropUndo.disabled = !cropHistory.canUndo;
	$cropRedo.disabled = !cropHistory.canRedo;
}

function moveCropHistory(direction) {
	if (!cropHistory || $cropModal.classList.contains("loading")) {
		return;
	}

	commitCropHistory();

	const state = cropHistory.move(direction);

	crop = state.crop;

	cropOrientation = {
		rotation: state.adjustments.rotation,
		flipX: state.adjustments.flipX,
		flipY: state.adjustments.flipY
	};

	$cropAspectMode.value = state.aspect;
	$cropRatioWidth.value = state.ratioWidth;
	$cropRatioHeight.value = state.ratioHeight;

	selectStitchReference(state.reference);

	$stitchFeather.value = state.feather;

	for (const input of $cropAdjustmentInputs) {
		input.value = state.adjustments[input.id.slice(5)];
	}

	updateCropAspectRatio();

	// Preserve the exact snapshot, including a temporary Shift-constrained crop.
	crop = state.crop;

	refreshCropEditor();

	$cropUndo.disabled = !cropHistory.canUndo;
	$cropRedo.disabled = !cropHistory.canRedo;
}

function refreshCropEditor() {
	updateCropAdjustments();

	for (const button of $cropModal.querySelectorAll("[data-crop-transform^='flip']")) {
		button.setAttribute("aria-pressed", String(Boolean(cropOrientation[button.dataset.cropTransform])));
	}

	renderCropPreview();
	renderCropSelection();
}

function setCropComparing(active) {
	cropComparing = active && Boolean(cropSourceImage);

	$cropCompare.setAttribute("aria-pressed", String(cropComparing));
	$cropStage.classList.toggle("crop-comparing", cropComparing);
	document.getElementById("crop-original-label").hidden = !cropComparing;

	renderCropPreview();
}

function resetCropTab(tab) {
	commitCropHistory();

	if (tab === "crop" || tab === "all") {
		crop = { x: 0, y: 0, width: 1, height: 1 };

		cropOrientation = {
			rotation: 0,
			flipX: false,
			flipY: false
		};

		resetCropAspect();
	}

	if (tab === "all") {
		selectStitchReference(null);

		$stitchGuides.checked = false;
		$stitchGuidesHint.hidden = true;
	}

	const panel = tab === "all" ? $cropModal : document.getElementById(`crop-panel-${tab}`);

	for (const input of panel.querySelectorAll('.crop-adjustments input')) {
		input.value = 0;
	}

	refreshCropEditor();
	commitCropHistory();
}

function transformCrop(action) {
	commitCropHistory();

	if (action === "flipX" || action === "flipY") {
		cropOrientation[action] = !cropOrientation[action];
		crop[action === "flipX" ? "x" : "y"] = action === "flipX" ? 1 - crop.x - crop.width : 1 - crop.y - crop.height;

		document.getElementById("crop-straighten").value *= -1;
	} else {
		const right = action === "right",
			previous = cropOrientation;

		cropOrientation = {
			rotation: (previous.rotation + (right ? 90 : 270)) % 360,
			flipX: previous.flipY,
			flipY: previous.flipX
		};

		crop = {
			x: right ? 1 - crop.y - crop.height : crop.y,
			y: right ? crop.x : 1 - crop.x - crop.width,
			width: crop.height,
			height: crop.width
		};
	}

	updateCropAspectRatio();
	refreshCropEditor();
	commitCropHistory();
}

function selectCropTab(selected) {
	for (const tab of $cropTabs) {
		const active = tab === selected;

		tab.setAttribute("aria-selected", String(active));
		tab.tabIndex = active ? 0 : -1;
		document.getElementById(tab.getAttribute("aria-controls")).hidden = !active;
	}

	$cropStage.classList.toggle("crop-stage-readonly", selected !== $cropTabs[0]);
	cropDrag = null;

	if (selected === $stitchTab && !$stitchReferences.childElementCount) {
		renderStitchReferences();
	}

	renderCropPreview();
}

function updateCropApply() {
	$applyCropBtn.disabled = !$cropRatioError.hidden || $cropModal.classList.contains("loading") || Boolean(stitchPreview && !stitchPreview.image);
	$applyCropBtn.textContent = stitchPreview ? "Apply Stitch" : "Apply Changes";
}

function setupStitch(job) {
	$stitchTab.hidden = !job?.croppedReferences?.some(Boolean);
	$stitchGuides.checked = false;
	$stitchGuidesHint.hidden = true;
	$stitchFeather.value = job?.stitch?.feather || 0;

	selectStitchReference(job?.stitch?.index ?? null);
}

function renderStitchReferences() {
	cropJob.croppedReferences.forEach((reference, index) => {
		if (!reference) {
			return;
		}

		const button = document.createElement("button"),
			image = document.createElement("img"),
			label = document.createElement("span");

		button.type = "button";
		button.value = index;
		button.setAttribute("aria-pressed", String(stitchPreview?.index === index));
		label.textContent = `Reference ${index + 1}`;
		image.alt = "";
		image.draggable = false;

		bindImage(image, reference.original, 256);

		button.append(image, label);
		$stitchReferences.append(button);

		button.addEventListener("click", () => {
			selectStitchReference(stitchPreview?.index === index ? null : index);
			renderCropPreview();
			commitCropHistory();
		});
	});
}

async function loadStitchPreview(preview) {
	try {
		const image = new Image(),
			[url, info] = await Promise.all([preview.lease.url, assetInfo(preview.reference.original)]);

		if (stitchPreview !== preview) {
			return;
		}

		image.src = url;

		await image.decode();

		if (stitchPreview === preview) {
			preview.image = image;
			$stitchStatus.textContent = `Output: ${info.width} x ${info.height} px`;

			updateCropApply();
			renderCropPreview();
		}
	} catch (error) {
		if (stitchPreview === preview) {
			$stitchStatus.textContent = `Could not load the original: ${errorMessage(error)}`;

			selectCropTab($stitchTab);
		}
	}
}

function selectStitchReference(index) {
	if (index === (stitchPreview?.index ?? null)) {
		return;
	}

	const reference = cropJob?.croppedReferences?.[index];

	for (const button of $stitchReferences.children) {
		button.setAttribute("aria-pressed", String(Number(button.value) === index));
	}

	stitchPreview?.lease.release();
	stitchPreview = null;
	$stitchStatus.textContent = "";
	$stitchSettings.hidden = !reference;

	if (reference) {
		stitchPreview = {
			index: index,
			reference: reference,
			lease: acquireImage(reference.original, 1000),
			image: null
		};

		$stitchStatus.textContent = "Loading original...";

		loadStitchPreview(stitchPreview);
	}

	updateCropApply();
}

function renderCropPreview() {
	const stitching = stitchPreview && $cropStage.classList.contains("crop-stage-readonly");

	$cropSelection.hidden = Boolean(stitching);

	if (!cropSourceImage?.complete || !cropSourceImage.naturalWidth || (stitching && !stitchPreview.image)) {
		$cropImage.width = 1;
		$cropImage.height = 1;

		return;
	}

	const adjustments = readCropAdjustments();

	if (stitching) {
		if (cropComparing) {
			renderEditedImage($cropImage, stitchPreview.image, {});
		} else {
			adjustments.crop = crop;

			const showGuides = $stitchGuides.checked && $stitchTab.getAttribute("aria-selected") === "true";

			renderEditedImage($stitchPatch, cropSourceImage, adjustments);
			drawStitchedImage($cropImage, stitchPreview.image, $stitchPatch, stitchPreview.reference, $stitchFeather.valueAsNumber, showGuides);
		}

		return;
	}

	if (cropComparing) {
		const frame = imageFrame(cropSourceImage.naturalWidth, cropSourceImage.naturalHeight, adjustments),
			scale = Math.min(frame.width / cropSourceImage.naturalWidth, frame.height / cropSourceImage.naturalHeight),
			width = cropSourceImage.naturalWidth * scale,
			height = cropSourceImage.naturalHeight * scale;

		$cropImage.width = frame.width;
		$cropImage.height = frame.height;
		$cropImage.getContext("2d").drawImage(cropSourceImage, (frame.width - width) / 2, (frame.height - height) / 2, width, height);

		return;
	}

	renderEditedImage($cropImage, cropSourceImage, adjustments);
}

function openCropModal(item, isGeneration = false) {
	const trigger = document.activeElement;

	closeCropModal();

	cropTrigger = trigger;
	cropController = new AbortController();
	cropItem = isGeneration ? null : item;
	cropJob = isGeneration ? item : null;

	setupStitch(cropJob);

	crop = item.crop ? { ...item.crop } : { x: 0, y: 0, width: 1, height: 1 };
	cropOriginalRatio = 1;
	cropOrientation = {
		rotation: item.rotation || 0,
		flipX: Boolean(item.flipX),
		flipY: Boolean(item.flipY)
	};

	resetCropAspect();

	for (const input of $cropAdjustmentInputs) {
		input.value = item[input.id.slice(5)] || 0;
	}

	$cropTitle.textContent = isGeneration ? "Edit Generation" : "Edit Reference";

	const initialTab = stitchPreview ? $stitchTab : $cropTabs[0];

	updateCropAdjustments();
	selectCropTab(initialTab);

	cropHistory = new EditHistory(cropSnapshot());

	$cropUndo.disabled = true;
	$cropRedo.disabled = true;

	const source = new Image(),
		original = isGeneration ? item.originalResult || item.result : item.original;

	cropSourceImage = source;

	source.onload = async () => {
		try {
			const info = await assetInfo(original);

			if (cropSourceImage === source) {
				cropOriginalRatio = info.width / info.height;

				updateCropAspectRatio();
				refreshCropEditor();
			}
		} catch (error) {
			if (cropSourceImage === source) {
				closeCropModal();

				alert(`Could not load image: ${errorMessage(error)}`);
			}
		}
	};

	bindImage(source, original, 1000);
	$cropModal.classList.add("open");
	initialTab.focus();

	requestAnimationFrame(renderCropSelection);
}

function closeCropModal() {
	cropSession++;
	cropController?.abort();
	cropController = null;

	if (cropSourceImage) {
		releaseImage(cropSourceImage);
	}

	selectStitchReference(null);
	releaseImages($stitchReferences);

	$stitchReferences.replaceChildren();

	$stitchPatch.width = 1;
	$stitchPatch.height = 1;
	$cropImage.width = 1;
	$cropImage.height = 1;
	$applyCropBtn.disabled = false;

	$cropModal.classList.remove("loading");
	$cropModal.classList.remove("open");

	cropItem = null;
	cropJob = null;
	cropSourceImage = null;
	cropHistory = null;

	setCropComparing(false);

	cancelAnimationFrame(cropPreviewFrame);

	crop = null;
	cropDrag = null;

	cropTrigger?.focus();
	cropTrigger = null;
}

function updateComparisonPosition() {
	const position = $comparisonRange.value;

	$comparisonBeforeClip.style.clipPath = `inset(0 ${100 - position}% 0 0)`;
	$comparisonDivider.style.left = `${position}%`;
}

function openComparisonModal(job) {
	const refs = job.payload?.images || [];

	if (!job.result || refs.length === 0) {
		return;
	}

	$comparisonReferenceSelect.nextElementSibling?.remove();
	$comparisonReferenceSelect.style.display = "";
	$comparisonReferenceSelect.replaceChildren();

	refs.forEach((src, index) => {
		const option = document.createElement("option");

		option.value = src;
		option.textContent = `Reference ${index + 1}`;

		$comparisonReferenceSelect.appendChild(option);
	});

	dropdown($comparisonReferenceSelect);

	$comparisonReferencePicker.classList.toggle("hidden", refs.length < 2);

	bindImage($comparisonAfter, job.result);
	bindImage($comparisonBefore, refs[0]);

	$comparisonRange.value = 50;

	updateComparisonPosition();

	$comparisonModal.classList.add("open");
}

function updateUsageDisplay() {
	if (!currentUsageData) {
		return;
	}

	const val = currentUsageData[currentUsageType] || 0,
		label = UsageLabels[currentUsageType];

	$usageDisplay.textContent = `${label.short} / ${formatMoney(val)}`;
	$usageDisplay.title = `Paws: ${label.tooltip}`;
}

function updateAvailableOptions() {
	if (!resDropdown || !aspectDropdown || !qualityDropdown) {
		return;
	}

	const selectedModel = modelsData.find(mdl => mdl.id === $model.value),
		eta = modelETA(selectedModel);

	$modelETA.textContent = eta ? `ETA ~${formatDuration(eta)}` : "";

	if (!selectedModel) {
		return;
	}

	const options = selectedModel.options || {},
		resolutions = options.resolutions?.length ? options.resolutions : ["1K"],
		qualities = options.qualities?.length ? options.qualities : ["auto"];

	const aspectRatios = [
		"auto",
		...(Array.isArray(options.aspect_ratios) ? options.aspect_ratios.filter((ratio) => ratio !== "auto") : []),
	];

	resDropdown = extendEstimateOptions($resolution, resolutions, resDropdown);
	aspectDropdown = extendEstimateOptions($aspectRatio, aspectRatios, aspectDropdown);
	qualityDropdown = extendEstimateOptions($quality, qualities, qualityDropdown);

	resDropdown.setAvailable(resolutions);
	aspectDropdown.setAvailable(aspectRatios);
	qualityDropdown.setAvailable(qualities);

	store("resolution", $resolution.value);
	store("aspect", $aspectRatio.value);
	store("quality", $quality.value);

	updateResolutionEstimate();
}

function extendEstimateOptions(select, values, current) {
	const missing = values.filter(value => !Array.from(select.options).some(option => option.value === value));

	if (!missing.length) {
		return current;
	}

	for (const value of missing) {
		select.add(new Option(value, value));
	}

	return dropdown(select);
}

function updateResolutionEstimate() {
	const $costSpan = document.getElementById("resolution-estimate-cost"),
		seq = ++costEstimateSeq;

	clearTimeout(costEstimateTimer);
	costEstimateController?.abort();

	if (!$costSpan) {
		return;
	}

	if (referenceImages.some(item => item.replace)) {
		setCostEstimate($costSpan, "idle", "waiting for images");

		return;
	}

	if (!$model.value) {
		setCostEstimate($costSpan, "idle", "select a model");

		return;
	}

	setCostEstimate($costSpan, "loading", "calculating...");

	costEstimateTimer = setTimeout(() => fetchCostEstimate($costSpan, seq), 250);
}

async function referenceImageSize(item, max) {
	const source = item.processed || item.original;

	let cached = referenceSizeCache.get(item);

	if (cached?.source !== source) {
		cached = { source, promise: assetInfo(source) };

		referenceSizeCache.set(item, cached);
	}

	try {
		const info = await cached.promise;

		if (!info || !Number.isFinite(info.width) || !Number.isFinite(info.height) || info.width <= 0 || info.height <= 0) {
			throw new Error(`Missing image dimensions: ${source}`);
		}

		const scale = max > 0 ? Math.min(1, max / Math.max(info.width, info.height)) : 1;

		return {
			width: Math.max(1, Math.round(info.width * scale)),
			height: Math.max(1, Math.round(info.height * scale)),
		};
	} catch (error) {
		if (referenceSizeCache.get(item) === cached) {
			referenceSizeCache.delete(item);
		}

		throw error;
	}
}

async function fetchCostEstimate($costSpan, seq) {
	const request = {
		model: $model.value,
		quality: $quality.value,
		aspect: $aspectRatio.value,
		resolution: $resolution.value,
		prompt: $prompt.value,
		system: $systemMessage.value,
	};

	if (!request.model || seq !== costEstimateSeq) {
		return;
	}

	const controller = new AbortController();
	costEstimateController = controller;

	try {
		const max = Number($maxRefResolution.value),
			references = await Promise.all(referenceImages.map(item => referenceImageSize(item, max)));

		if (seq !== costEstimateSeq) {
			return;
		}

		const data = await requestJSON("/-/cost", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ ...request, references }),
			signal: controller.signal,
		});

		if (seq !== costEstimateSeq) {
			return;
		}

		const available = data.available !== false && Number.isFinite(data.estimate) && data.estimate >= 0;

		const title = [
			data.source === "fallback" ? "Fallback estimate." : "Estimated cost for one image.",
			...(data.notes || []),
		].filter(Boolean).join("\n");

		if (available) {
			const range = Number.isFinite(data.maximum) && data.maximum > data.estimate
				? `–${formatMoney(data.maximum)}`
				: "";

			setCostEstimate($costSpan, "ready", `~${formatMoney(data.estimate)}${range}`, title);
		} else {
			setCostEstimate($costSpan, "unavailable", "unavailable", title);
		}
	} catch (error) {
		if (seq === costEstimateSeq && !controller.signal.aborted) {
			setCostEstimate($costSpan, "error", errorMessage(error));
		}
	}
}

function setCostEstimate($costSpan, state, text, title = "") {
	$costSpan.dataset.state = state;
	$costSpan.textContent = text;
	$costSpan.title = title;
}

function setComposerPane(pane, persist = true) {
	const nextPane = pane === "system" ? "system" : "prompt";

	$composerTabs.forEach(tab => {
		const isActive = tab.dataset.pane === nextPane;
		tab.classList.toggle("active", isActive);
		tab.setAttribute("aria-selected", isActive ? "true" : "false");
	});

	if (nextPane === "prompt") {
		$prompt.classList.remove("hidden");
		$systemMessage.classList.add("hidden");
		$systemDefaultToggle.classList.add("hidden");
	} else {
		$prompt.classList.add("hidden");
		$systemMessage.classList.remove("hidden");
		$systemDefaultToggle.classList.remove("hidden");
	}

	activeComposerPane = nextPane;

	if (persist) {
		store("activeComposerPane", nextPane);
	}
}

function updateGenerateButton() {
	$generateBtn.disabled = !modelsReady || referenceImages.some(item => item.replace);
}

function renderReferenceImages() {
	releaseImages($refImagesContainer);

	$refImagesContainer.querySelectorAll(".ref-img-wrapper").forEach(el => el.remove());

	referenceImages.forEach((item, index) => {
		const wrapper = document.createElement("div");

		wrapper.className = "ref-img-wrapper";
		wrapper.__refItem = item;

		const img = document.createElement("img");

		bindResponsiveImage(img, item.processed || item.original);

		wrapper.appendChild(img);

		const rmBtn = document.createElement("button");

		rmBtn.className = "rm-ref-btn";
		rmBtn.textContent = "\u00d7";
		rmBtn.title = item.replace ? "Remove replacement slot" : "Remove image";
		rmBtn.setAttribute("aria-label", `Remove reference ${index + 1}`);

		rmBtn.addEventListener("click", () => {
			if (cropItem === item) {
				closeCropModal();
			}

			if (resizeState?.item === item) {
				closeResizeModal();
			}

			referenceImages.splice(index, 1);
			$referenceError.textContent = "";

			renderReferenceImages();
		});

		$refImagesContainer.insertBefore(wrapper, $addRefBtn);

		if (item.replace) {
			const replace = document.createElement("button"),
				label = document.createElement("span");

			img.draggable = false;
			img.alt = "";
			wrapper.classList.add("ref-placeholder");
			replace.className = "replace-ref-btn";
			replace.title = `Replace reference ${index + 1}`;
			replace.setAttribute("aria-label", replace.title);
			label.textContent = `Replace #${index + 1}`;

			replace.append(label);

			replace.addEventListener("click", () => chooseReferenceFiles(item));

			wrapper.append(replace, rmBtn);

			return;
		}

		const actions = document.createElement("div"),
			editBtn = document.createElement("button"),
			downloadBtn = document.createElement("button"),
			downloadIcon = document.createElement("span"),
			resizeBtn = document.createElement("button");

		actions.className = "ref-actions";
		editBtn.className = "ref-control edit-ref-btn";
		editBtn.textContent = "Edit";
		editBtn.title = "Crop and adjust image";
		editBtn.addEventListener("pointerdown", event => event.stopPropagation());
		editBtn.addEventListener("click", () => openCropModal(item));

		downloadBtn.className = "ref-control download-ref-btn";
		downloadBtn.title = "Download reference image";
		downloadBtn.setAttribute("aria-label", "Download reference image");
		downloadIcon.className = "download-ref-icon";
		downloadIcon.setAttribute("aria-hidden", "true");

		downloadBtn.append(downloadIcon);

		downloadBtn.addEventListener("pointerdown", event => event.stopPropagation());
		downloadBtn.addEventListener("click", () => downloadReferenceImage(item, index));

		resizeBtn.className = "ref-control resize-ref-btn";
		resizeBtn.textContent = "...";
		resizeBtn.title = "Resize reference image";
		resizeBtn.setAttribute("aria-label", "Resize reference image");

		resizeBtn.addEventListener("pointerdown", event => event.stopPropagation());
		resizeBtn.addEventListener("click", () => openResizeModal(item, resizeBtn));

		assetInfo(item.processed || item.original).then(info => {
			resizeBtn.textContent = `${info.width}x${info.height}`;
			resizeBtn.setAttribute("aria-label", `Resize reference image, ${info.width} by ${info.height} pixels`);
			resizeBtn.disabled = false;
		}).catch(error => {
			resizeBtn.textContent = "Unavailable";
			resizeBtn.disabled = true;

			console.error("Failed to load reference dimensions", error);
		});

		actions.append(editBtn, downloadBtn);
		wrapper.append(actions, resizeBtn, rmBtn);

		wrapper.draggable = true;

		wrapper.addEventListener("dragstart", event => {
			startAssetDrag(event, item.processed || item.original);

			event.dataTransfer.setData("application/paws-ref-sort", "true");
			event.dataTransfer.setData("application/paws-reference-image", "reference");
			event.dataTransfer.effectAllowed = "move";

			setTimeout(() => wrapper.classList.add("dragging"), 0);
		});

		wrapper.addEventListener("dragend", () => {
			wrapper.classList.remove("dragging");

			const newImages = [];

			$refImagesContainer.querySelectorAll(".ref-img-wrapper").forEach(w => {
				if (w.__refItem) {
					newImages.push(w.__refItem);
				}
			});

			referenceImages.length = 0;
			referenceImages.push(...newImages);

			store("referenceImages", referenceImages);

			renderReferenceImages();
		});

		wrapper.addEventListener("dragover", event => {
			const types = Array.from(event.dataTransfer.types);

			if (!types.includes("application/paws-ref-sort")) {
				return;
			}

			event.preventDefault();
			event.dataTransfer.dropEffect = "move";

			const draggingNode = $refImagesContainer.querySelector(".dragging");

			if (!draggingNode || draggingNode === wrapper) {
				return;
			}

			const siblings = [...$refImagesContainer.querySelectorAll(".ref-img-wrapper")],
				draggingIndex = siblings.indexOf(draggingNode),
				targetIndex = siblings.indexOf(wrapper);

			if (draggingIndex < targetIndex) {
				wrapper.after(draggingNode);
			} else {
				wrapper.before(draggingNode);
			}
		});
	});

	const next = referenceImages.findIndex(item => item.replace),
		hint = document.getElementById("reference-hint");

	hint.textContent = next < 0 ? "" : `Paste or drop to fill #${next + 1} next, or click a marked image.`;
	$refCount.textContent = `(${referenceImages.length}/${MaxImages})`;

	const showAdd = referenceImages.length === 1 || (next < 0 && referenceImages.length < MaxImages);

	$addRefBtn.classList.toggle("hidden", !showAdd);
	$addRefBtn.disabled = next >= 0;
	$addRefBtn.title = next >= 0 ? "Fill the replacement slot first" : "Add reference image";

	const totalElements = referenceImages.length + (showAdd ? 1 : 0);

	$refImagesContainer.setAttribute("data-total", totalElements);

	store("referenceImages", referenceImages);

	updateGenerateButton();
	updateResolutionEstimate();
}

function addReferenceImages(sources, target = null) {
	// Serialize batches so overlapping pastes and drops fill slots in input order.
	const draft = referenceImages;

	referenceImports = referenceImports.then(() => importReferences(draft, sources, target)).catch(error => {
		if (draft === referenceImages) {
			$referenceError.textContent = errorMessage(error);
		}
	});

	return referenceImports;
}

async function importReferences(draft, sources, target) {
	if (draft !== referenceImages) {
		return;
	}

	$referenceError.textContent = "";

	for (const source of sources) {
		if (typeof source !== "string" && !source.type.startsWith("image/")) {
			$referenceError.textContent = "Only image files can be used as references.";

			continue;
		}

		const slot = target && draft.includes(target) ? target : draft.find(item => item.replace);

		if (!slot && draft.length >= MaxImages) {
			$referenceError.textContent = `You can use up to ${MaxImages} reference images. Remove one to add another.`;

			return;
		}

		let id;

		try {
			id = await importAsset(source);
		} catch (error) {
			if (draft !== referenceImages) {
				return;
			}

			$referenceError.textContent = `Could not add reference image: ${errorMessage(error)}`;

			continue;
		}

		if (draft !== referenceImages) {
			return;
		}

		const index = slot ? draft.indexOf(slot) : draft.length;

		if (index >= 0) {
			draft[index] = { original: id, processed: id };

			renderReferenceImages();
		}

		target = null;
	}
}

async function useAsReference(job) {
	if (!job.result) {
		return;
	}

	await addReferenceImages([job.result]);
}

function loadSettings(job) {
	if (!job.payload) {
		return;
	}

	const payload = job.payload;

	if (payload.model) {
		$model.value = payload.model;

		store("model", payload.model);
	}

	if (payload.image?.resolution) {
		$resolution.value = payload.image.resolution;

		store("resolution", payload.image.resolution);
	}

	if (payload.image?.aspect) {
		$aspectRatio.value = payload.image.aspect;

		store("aspect", payload.image.aspect);
	}

	if (payload.image?.quality) {
		$quality.value = payload.image.quality;

		store("quality", payload.image.quality);
	}

	if (payload.system !== undefined) {
		if (payload.system === SystemPrompt) {
			$useDefaultSystem.checked = true;

			$systemMessage.disabled = true;
			$systemMessage.style.opacity = "0.5";

			useDefaultSys = true;

			store("useDefaultSystem", true);

			$systemMessage.value = SystemPrompt;

			store("system", SystemPrompt);
		} else {
			$useDefaultSystem.checked = false;

			$systemMessage.disabled = false;
			$systemMessage.style.opacity = "1";

			useDefaultSys = false;

			store("useDefaultSystem", false);

			$systemMessage.value = payload.system;

			store("customSystem", payload.system);
			store("system", payload.system);
		}
	}

	if (payload.prompt !== undefined) {
		$prompt.value = payload.prompt;

		store("prompt", payload.prompt);
	}

	if (job.referenceResolution !== undefined) {
		$maxRefResolution.value = String(job.referenceResolution);
		store("maxRefResolution", $maxRefResolution.value);
	}

	updateAvailableOptions();

	$referenceError.textContent = "";

	referenceImports = Promise.resolve();

	referenceImages = (payload.images || []).slice(0, MaxImages).map((id, index) => {
		if (job.templateSlots?.includes(index)) {
			return { original: id, replace: true };
		}

		if (job.croppedReferences?.[index]) {
			return structuredClone(job.croppedReferences[index]);
		}

		return { original: id, processed: id };
	});

	renderReferenceImages();
	syncPresetSelection(true);

	$refImagesContainer.querySelector(".replace-ref-btn")?.focus();
}

function createAutoRetries(execution) {
	const select = document.createElement("select");

	select.className = "auto-retries";
	select.title = "Auto-retries left for this generation. HTTP and network errors stop immediately.";
	select.setAttribute("aria-label", "Auto-retries left");

	for (let count = 0; count <= 10; count++) {
		select.add(new Option(String(count), String(count)));
	}

	select.value = String(execution.remaining);

	select.addEventListener("change", () => {
		execution.remaining = Number(select.value);

		sessionStorage.setItem(execution.streamKey, select.value);
	});

	return select;
}

function createGenerationProgress(card, eta, startedAt) {
	const progress = document.createElement("div");

	progress.className = "generation-progress";

	card.appendChild(progress);

	if (!eta) {
		const spinner = document.createElement("div");

		spinner.className = "spinner";
		progress.appendChild(spinner);

		return;
	}

	const label = document.createElement("span"),
		bar = document.createElement("div");

	bar.className = "generation-track";
	bar.style.setProperty("--eta", `${eta}ms`);
	bar.style.setProperty("--delay", `${Math.min(0, startedAt - Date.now())}ms`);
	bar.style.setProperty("--seconds", eta / 1000);
	bar.setAttribute("role", "progressbar");
	bar.setAttribute("aria-valuemax", eta);
	bar.setAttribute("aria-label", "Time elapsed against estimated generation time");

	bar.appendChild(document.createElement("span"));
	progress.append(label, bar);

	return elapsed => {
		const remaining = eta - Math.floor(elapsed / 1000) * 1000;

		progress.classList.toggle("overdue", remaining <= 0);
		bar.setAttribute("aria-valuenow", Math.min(elapsed, eta));

		if (remaining > 0) {
			label.textContent = `~${formatDuration(remaining)} left`;
		} else {
			label.textContent = remaining === 0 ? "Still generating" : `${formatDuration(-remaining)} over estimate`;
		}
	};
}

function createJobDOM(job) {
	const card = document.createElement("div"),
		execution = executions.get(job.id),
		selectedModel = modelsData.find(mdl => mdl.id === job.payload.model),
		promptText = job.payload.prompt,
		refs = job.payload.images || [],
		isTemplate = Boolean(job.templateSlots?.length);

	card.className = "job-card";
	card.dataset.jobId = job.id;
	card.classList.toggle("pinned", Boolean(job.pinned));
	card.classList.toggle("template", isTemplate);

	if (job.status === "errored") {
		card.classList.add("errored");
	}

	const imgContainer = document.createElement("div");

	imgContainer.className = "job-image-container";

	const img = document.createElement("img");

	img.className = "result-image";

	if (job.status !== "done" && !job.result) {
		img.classList.add("blurred", "hidden");
	} else if (job.result) {
		bindResponsiveImage(img, job.result);

		if (job.status === "done") {
			img.draggable = true;
		} else {
			img.classList.add("blurred");
		}
	}

	const actions = document.createElement("div");

	actions.className = "job-actions";

	const closeBtn = document.createElement("button");

	closeBtn.className = "action-btn close-btn";
	closeBtn.innerHTML = deleteSvg;
	closeBtn.title = "Cancel / Remove";

	const pinBtn = document.createElement("button");

	pinBtn.className = "job-menu-item pin-menu-item";
	pinBtn.type = "button";
	pinBtn.innerHTML = `${pinSvg}<span>${job.pinned ? "Unpin generation" : "Pin generation"}</span>`;
	pinBtn.title = job.pinned ? "Unpin generation" : "Pin generation";
	pinBtn.classList.toggle("active", Boolean(job.pinned));
	pinBtn.setAttribute("aria-pressed", String(Boolean(job.pinned)));

	const badges = document.createElement("div"),
		pinnedBadge = document.createElement("div");

	badges.className = "job-badges";

	pinnedBadge.className = "job-pinned-badge";
	pinnedBadge.innerHTML = pinSvg;
	pinnedBadge.title = "Pinned generation";
	pinnedBadge.classList.toggle("hidden", !job.pinned);

	badges.append(pinnedBadge);

	const templateIcon = document.getElementById("template-icon").content,
		templateBtn = document.createElement("button");

	templateBtn.type = "button";
	templateBtn.className = "job-menu-item template-menu-item";
	templateBtn.disabled = !refs.length;

	templateBtn.append(templateIcon.cloneNode(true), isTemplate ? "Edit template" : "Create template");

	if (!refs.length) {
		templateBtn.title = "Templates need at least one reference image";
	}

	const moveIndicator = document.createElement("span");

	moveIndicator.className = "move-indicator";
	moveIndicator.innerHTML = moveSvg;
	moveIndicator.setAttribute("aria-hidden", "true");

	const dlBtn = document.createElement("button");

	dlBtn.className = "action-btn";

	if (job.status !== "done") {
		dlBtn.classList.add("hidden");
	}

	dlBtn.innerHTML = downloadSvg;
	dlBtn.title = "Download";

	const retryBtn = document.createElement("button");

	retryBtn.className = "action-btn";

	if (execution) {
		retryBtn.classList.add("hidden");
	}

	retryBtn.innerHTML = retrySvg;
	retryBtn.title = "Retry";

	if (job.retryCount > 0) {
		const retryBadge = document.createElement("span");

		retryBadge.className = "job-retry-badge";
		retryBadge.title = job.retryCount === 1 ? "1 retry" : `${job.retryCount} retries`;
		retryBadge.setAttribute("role", "img");
		retryBadge.setAttribute("aria-label", retryBadge.title);
		retryBadge.append(retryBtn.querySelector("svg").cloneNode(true), String(job.retryCount));

		badges.appendChild(retryBadge);
	}

	const menu = document.createElement("div");

	menu.className = "job-menu";
	const useRefItem = document.createElement("button");

	useRefItem.className = "job-menu-item";
	useRefItem.innerHTML = `${imageSvg} Use as Reference`;
	useRefItem.type = "button";

	if (!job.result) {
		useRefItem.disabled = true;
	}

	const compareItem = document.createElement("button");

	compareItem.className = "job-menu-item";
	compareItem.innerHTML = `${compareSvg} Compare Before / After`;
	compareItem.type = "button";

	if (!job.result || refs.length === 0) {
		compareItem.disabled = true;
	}

	const editImageItem = document.createElement("button");

	editImageItem.className = "job-menu-item";
	editImageItem.innerHTML = `${editSvg} Crop / Adjust Image`;
	editImageItem.type = "button";
	editImageItem.disabled = job.status !== "done";

	const loadSettingsItem = document.createElement("button");

	loadSettingsItem.className = "job-menu-item";
	loadSettingsItem.type = "button";

	if (isTemplate) {
		const badge = document.createElement("button");

		badge.type = "button";
		badge.className = "job-template-badge";
		badge.title = "Load template";
		badge.setAttribute("aria-label", badge.title);

		badge.append(templateIcon.cloneNode(true));

		badge.addEventListener("click", () => loadSettingsItem.click());

		badges.append(badge);
		loadSettingsItem.append(templateIcon.cloneNode(true), "Load Template");
	} else {
		loadSettingsItem.append(editImageItem.querySelector("svg").cloneNode(true), "Load Settings");
	}

	const copyPromptItem = document.createElement("button");

	copyPromptItem.className = "job-menu-item";
	copyPromptItem.innerHTML = `${copySvg} Copy Entire Prompt`;
	copyPromptItem.type = "button";

	const promptHeading = document.createElement("div"),
		imageHeading = document.createElement("div");

	promptHeading.className = "job-menu-heading";
	promptHeading.textContent = "Prompt";
	imageHeading.className = "job-menu-heading";
	imageHeading.textContent = "Image";

	menu.appendChild(pinBtn);
	menu.appendChild(templateBtn);
	menu.appendChild(promptHeading);
	menu.appendChild(loadSettingsItem);
	menu.appendChild(copyPromptItem);
	menu.appendChild(imageHeading);
	menu.appendChild(editImageItem);
	menu.appendChild(useRefItem);
	menu.appendChild(compareItem);

	actions.appendChild(closeBtn);
	actions.appendChild(retryBtn);
	actions.appendChild(dlBtn);

	imgContainer.appendChild(img);
	card.appendChild(imgContainer);

	let updateProgress;

	if (execution?.cancelRetry) {
		const cancel = document.createElement("button");

		cancel.type = "button";
		cancel.className = "action-btn cancel-retry";
		cancel.title = "Cancel auto-retry";
		cancel.setAttribute("aria-label", cancel.title);
		cancel.style.setProperty("--retry-duration", `${RetryDelay}ms`);
		cancel.style.setProperty("--retry-delay", `${execution.retryStartedAt - performance.now()}ms`);
		cancel.addEventListener("click", execution.cancelRetry);

		actions.appendChild(cancel);
	} else if (execution) {
		updateProgress = createGenerationProgress(card, modelETA(selectedModel), job.startedAt);
		actions.appendChild(createAutoRetries(execution));
	}

	imgContainer.appendChild(actions);

	const indicators = document.createElement("div"),
		specs = document.createElement("div");

	indicators.className = "job-indicators";
	specs.className = "job-specs";

	const resolution = job.payload.image?.resolution;

	if (resolution) {
		const resBadge = document.createElement("span");

		resBadge.className = "spec-badge";
		resBadge.textContent = resolution;

		specs.appendChild(resBadge);
	}

	const aspectBadge = document.createElement("span");

	aspectBadge.className = "spec-badge hidden";

	specs.appendChild(aspectBadge);

	const quality = job.payload.image?.quality;

	if (quality) {
		const qualityBadge = document.createElement("span");

		qualityBadge.className = "spec-badge";
		qualityBadge.textContent = quality;

		specs.appendChild(qualityBadge);
	}

	if (job.result) {
		assetInfo(job.result).then(info => {
			if (info && card.isConnected) {
				aspectBadge.textContent = calculateAspectRatio(info.width, info.height);
				aspectBadge.classList.remove("hidden");
			}
		});
	}

	indicators.append(badges, specs);
	imgContainer.appendChild(indicators);

	const meta = document.createElement("div");

	meta.className = "job-meta";
	meta.draggable = true;

	if (refs.length > 0) {
		const refsDiv = document.createElement("div");

		refsDiv.className = "job-refs";

		for (const src of refs) {
			const refImg = document.createElement("img");

			bindImage(refImg, src, Math.ceil(24 * devicePixelRatio * 1.5 / 64) * 64, "cover", "reference");

			refImg.draggable = true;

			refImg.addEventListener("dragstart", event => {
				startAssetDrag(event, src);

				event.dataTransfer.setData("application/paws-reference-image", "reference");
				event.dataTransfer.effectAllowed = "copy";
			});

			refImg.addEventListener("click", event => {
				event.stopPropagation();
				openImageModal(src);
			});

			refsDiv.appendChild(refImg);
		}

		meta.appendChild(refsDiv);
	}

	const modelName = selectedModel?.name || job.payload.model,
		modelAuthor = selectedModel?.author;

	const modelIndicator = document.createElement("div");

	modelIndicator.className = "job-model";

	if (modelAuthor) {
		const modelIcon = document.createElement("img");

		modelIcon.src = `/icons/${modelAuthor}.svg`;
		modelIcon.className = "model-provider-icon";

		modelIndicator.appendChild(modelIcon);
	}

	const modelLabel = document.createElement("span");

	modelLabel.textContent = modelName;

	modelIndicator.appendChild(modelLabel);

	const timerBadge = document.createElement("span");

	timerBadge.className = "job-timer meta-timer";

	function updateTimer() {
		const elapsed = Math.max(0, Date.now() - job.startedAt);

		timerBadge.textContent = formatDuration(elapsed);
		updateProgress?.(elapsed);
	}

	if (job.duration) {
		timerBadge.textContent = formatDuration(job.duration);
	} else if (job.startedAt && job.status === "pending") {
		updateTimer();
	} else {
		timerBadge.classList.add("hidden");
	}

	modelIndicator.appendChild(timerBadge);

	const costBadge = document.createElement("span");

	costBadge.className = "cost-badge hidden";

	if (job.cost) {
		costBadge.textContent = formatMoney(job.cost);
		costBadge.classList.remove("hidden");
	}

	modelIndicator.appendChild(costBadge);

	meta.appendChild(modelIndicator);

	const promptDiv = document.createElement("div");

	promptDiv.className = "job-prompt";
	promptDiv.title = promptText || "";

	if (promptText) {
		promptDiv.textContent = promptText;
	} else {
		const italic = document.createElement("i");

		italic.textContent = "No prompt provided";

		promptDiv.appendChild(italic);
	}

	meta.appendChild(promptDiv);
	meta.appendChild(moveIndicator);

	if (job.status === "errored") {
		const error = document.createElement("div"),
			heading = document.createElement("strong"),
			message = document.createElement("div");

		error.className = "job-error";
		heading.textContent = execution?.cancelRetry ? "Retry pending" : "Generation failed";

		message.className = "job-error-message";
		message.tabIndex = 0;
		message.textContent = errorMessage(job.error);

		error.append(heading, message);
		card.appendChild(error);
	}

	card.appendChild(meta);
	card.appendChild(menu);

	return {
		card: card,
		closeBtn: closeBtn,
		pinBtn: pinBtn,
		pinnedBadge: pinnedBadge,
		templateBtn: templateBtn,
		meta: meta,
		dlBtn: dlBtn,
		retryBtn: retryBtn,
		menu: menu,
		useRefItem: useRefItem,
		compareItem: compareItem,
		editImageItem: editImageItem,
		loadSettingsItem: loadSettingsItem,
		copyPromptItem: copyPromptItem,
		$img: img,
		$cost: costBadge,
		updateTimer: updateTimer,
	};
}

function setupJobUI(ui, job) {
	function confirmChange(action) {
		if (job.templateSlots?.length) {
			return confirm(`${action} this template generation?`);
		}

		return !job.pinned || confirm(`${action} this pinned generation?`);
	}

	ui.closeBtn.addEventListener("click", () => {
		if (!confirmChange("Remove")) {
			return;
		}

		executions.get(job.id)?.controller.abort();
		executions.delete(job.id);
		forgetStream(job);

		if (cropJob === job) {
			closeCropModal();
		}

		gallery.invalidate(job.id);

		jobs = jobs.filter(jb => jb.id !== job.id);

		saveJobs();
	});

	ui.retryBtn.addEventListener("click", () => {
		if (!confirmChange("Retry")) {
			return;
		}

		startGenerationJob(job);
	});

	ui.pinBtn.addEventListener("click", () => {
		job.pinned = !job.pinned;

		ui.card.classList.toggle("pinned", job.pinned);
		ui.pinBtn.classList.toggle("active", job.pinned);
		ui.pinBtn.title = job.pinned ? "Unpin generation" : "Pin generation";
		ui.pinBtn.querySelector("span").textContent = job.pinned ? "Unpin generation" : "Pin generation";
		ui.pinBtn.setAttribute("aria-pressed", String(job.pinned));
		ui.pinnedBadge.classList.toggle("hidden", !job.pinned);

		saveJobs();

		ui.menu.classList.remove("open");
		ui.card.classList.remove("menu-open");
	});

	ui.templateBtn.addEventListener("click", () => {
		closeJobMenus();

		editTemplate(job, slots => {
			if (slots.length) {
				job.templateSlots = slots;
			} else {
				delete job.templateSlots;
			}

			gallery.invalidate(job.id);

			saveJobs();
		});
	});

	ui.meta.addEventListener("dragstart", event => {
		if (event.target.closest(".job-refs")) {
			return;
		}

		closeJobMenus();

		draggedJobCard = ui.card;

		event.dataTransfer.setData("application/paws-job-reorder", job.id);
		event.dataTransfer.effectAllowed = "move";

		ui.card.style.animation = "none";
		ui.card.classList.add("reordering");
	});

	ui.meta.addEventListener("click", event => {
		if (!event.target.closest(".job-refs")) {
			ui.$img.click();
		}
	});

	ui.dlBtn.addEventListener("click", async () => {
		if (!job.result) {
			return;
		}

		const lease = acquireImage(job.result);

		try {
			const link = document.createElement("a"),
				info = await assetInfo(job.result);

			link.href = await lease.url;
			link.download = `p${(job.finishedAt || job.startedAt).toString(16)}.${info.type.split("/")[1] || "png"}`;

			link.click();
		} catch (error) {
			alert(`Could not download the image: ${errorMessage(error)}`);
		} finally {
			setTimeout(() => lease.release(), 1000);
		}
	});

	ui.$img.addEventListener("click", () => {
		if (job.status !== "pending" && job.result) {
			openImageModal(job.result);
		}
	});

	ui.card.addEventListener("contextmenu", event => {
		event.preventDefault();

		closeJobMenus();

		const panel = $grid.parentElement,
			panelRect = panel.getBoundingClientRect(),
			cardRect = ui.card.getBoundingClientRect();

		ui.menu.style.setProperty("--menu-max-width", `${Math.max(0, panel.clientWidth - 16)}px`);
		ui.menu.style.maxHeight = `${Math.max(0, panel.clientHeight - 16)}px`;
		ui.menu.classList.add("open");
		ui.card.classList.add("menu-open");

		const left = Math.max(panelRect.left + 8, Math.min(event.clientX, panelRect.left + panel.clientWidth - ui.menu.offsetWidth - 8)),
			top = Math.max(panelRect.top + 8, Math.min(event.clientY, panelRect.top + panel.clientHeight - ui.menu.offsetHeight - 8));

		ui.menu.style.left = `${left - cardRect.left}px`;
		ui.menu.style.top = `${top - cardRect.top}px`;
	});

	ui.useRefItem.addEventListener("click", () => {
		useAsReference(job);

		ui.menu.classList.remove("open");
		ui.card.classList.remove("menu-open");
	});

	ui.compareItem.addEventListener("click", () => {
		openComparisonModal(job);

		ui.menu.classList.remove("open");
		ui.card.classList.remove("menu-open");
	});

	ui.editImageItem.addEventListener("click", () => {
		closeJobMenus();
		openCropModal(job, true);
	});

	ui.loadSettingsItem.addEventListener("click", () => {
		closeJobMenus();
		loadSettings(job);
	});

	ui.copyPromptItem.addEventListener("click", async () => {
		try {
			await navigator.clipboard.writeText(`${job.payload.system || ""}\n\n${job.payload.prompt || ""}`);

			ui.menu.classList.remove("open");
			ui.card.classList.remove("menu-open");
		} catch (error) {
			console.error("Failed to copy prompt", error);

			alert(`Could not copy the prompt: ${errorMessage(error)}`);
		}
	});

	ui.$img.addEventListener("dragstart", event => {
		if (job.status === "pending" || !job.result) {
			event.preventDefault();

			return;
		}

		startAssetDrag(event, job.result);

		event.dataTransfer.setData("application/paws-result-image", job.id);
		event.dataTransfer.effectAllowed = "copy";
	});
}

async function waitForRetry(execution) {
	const signal = execution.controller.signal;

	execution.retryStartedAt = performance.now();

	const elapsed = await new Promise(resolve => {
		const timer = setTimeout(() => resolve(true), RetryDelay);

		execution.cancelRetry = () => {
			clearTimeout(timer);
			resolve(false);
		};

		signal.addEventListener("abort", execution.cancelRetry, { once: true });
	});

	signal.removeEventListener("abort", execution.cancelRetry);

	execution.cancelRetry = null;
	execution.retryStartedAt = null;

	return elapsed;
}

function forgetStream(job) {
	if (job.streamKey) {
		sessionStorage.removeItem(job.streamKey);

		delete job.streamKey;
	}
}

async function startGenerationJob(retryJob = null) {
	if (!retryJob && $generateBtn.disabled) {
		return;
	}

	let job;

	if (retryJob) {
		executions.get(retryJob.id)?.controller.abort();

		if (cropJob === retryJob) {
			closeCropModal();
		}

		gallery.invalidate(retryJob.id);

		job = retryJob;

		job.retryCount = (job.retryCount ?? 0) + 1;

		forgetStream(job);

		delete job.originalResult;
		delete job.crop;
		delete job.stitch;

		for (const key of ImageAdjustmentKeys) {
			delete job[key];
		}
	} else {
		const payload = {
			model: $model.value,
			system: $systemMessage.value.trim(),
			prompt: $prompt.value.trim(),
			images: referenceImages.map(img => img.processed || img.original),
			image: {
				resolution: $resolution.value,
				aspect: $aspectRatio.value,
				quality: $quality.value,
			},
		};

		if (!payload.system && !payload.prompt && payload.images.length === 0) {
			return;
		}

		job = {
			id: crypto.randomUUID(),
			referenceResolution: Number($maxRefResolution.value),
			payload: payload,
		};

		// Keep the original and its crop local to the job, outside the generation request.
		if (referenceImages.some(item => item.crop)) {
			job.croppedReferences = referenceImages.map(item => item.crop ? structuredClone(item) : null);
		}

		jobs.unshift(job);
	}

	return executeGeneration(job);
}

async function executeGeneration(job) {
	const controller = new AbortController(),
		execution = {
			controller: controller,
			streamKey: job.streamKey,
			// Reload the retry budget in this tab only, even when another tab joins the stream.
			remaining: job.streamKey ? Number(sessionStorage.getItem(job.streamKey)) : 0,
		},
		isCurrent = () => executions.get(job.id) === execution && !controller.signal.aborted;

	executions.set(job.id, execution);

	while (isCurrent()) {
		const resume = Boolean(job.streamKey);

		if (!resume) {
			job.status = "pending";
			job.result = null;
			job.error = null;
			job.cost = null;
			job.startedAt = Date.now();
			job.duration = null;
			job.finishedAt = null;
			job.streamKey = crypto.randomUUID();

			execution.streamKey = job.streamKey;

			if (execution.remaining) {
				sessionStorage.setItem(job.streamKey, String(execution.remaining));
			}

			// Store the recovery key before submitting a paid request.
			await saveJobs();
		}

		let retry = false;

		try {
			await runGenerationAttempt(job, controller.signal, isCurrent, resume);

			if (!isCurrent()) {
				return;
			}

			job.status = "done";
			job.finishedAt = Date.now();

			forgetStream(job);

			fetchUsage();
		} catch (error) {
			if (!isCurrent()) {
				return;
			}

			job.status = "errored";
			job.error = errorMessage(error);

			// Reload can interrupt the reader before pagehide. Keep the key for the next page.
			if (!(error instanceof NetworkError) && error?.name !== "AbortError") {
				forgetStream(job);
			}

			retry = error instanceof GenerationError && execution.remaining > 0;
		}

		job.duration = Date.now() - job.startedAt;

		if (retry) {
			const waiting = waitForRetry(execution);

			saveJobs();
			gallery.invalidate(job.id);

			const elapsed = await waiting;

			if (!isCurrent()) {
				return;
			}

			if (elapsed && execution.remaining > 0) {
				execution.remaining--;
				job.retryCount = (job.retryCount ?? 0) + 1;

				gallery.invalidate(job.id);

				continue;
			}
		}

		executions.delete(job.id);

		saveJobs();

		gallery.invalidate(job.id);

		return;
	}
}

async function runGenerationAttempt(job, signal, isCurrent, resume) {
	const releases = job.payload.images.map(retainAsset),
		headers = { "X-Paws-Stream": job.streamKey },
		cancel = () => fetch("/-/image", {
			method: "DELETE",
			headers: headers,
			keepalive: true,
		}).catch(() => { });

	try {
		signal.throwIfAborted();
		signal.addEventListener("abort", cancel, { once: true });

		if (!resume) {
			headers["Content-Type"] = "application/json";
		}

		await stream("/-/image", {
			method: resume ? "GET" : "POST",
			headers: headers,
			body: resume ? undefined : await prepareGenerationBody(job, signal, releases),
			signal: signal,
		}, async chunk => {
			if (!isCurrent()) {
				return;
			}

			if (chunk.type === "image") {
				if (!(chunk.data?.bytes instanceof Uint8Array) || !chunk.data.bytes.length || !/^image\/(png|jpeg|webp|gif|avif)$/.test(chunk.data.mime)) {
					throw new GenerationError("The provider returned an empty or unsupported image. Try another model.");
				}

				const id = await importAsset(new Blob([chunk.data.bytes], { type: chunk.data.mime }), signal);

				if (!isCurrent()) {
					return;
				}

				job.result = id;
			} else if (chunk.type === "usage") {
				job.cost = chunk.data;
			} else {
				return;
			}

			saveJobs();

			gallery.invalidate(job.id);
		});

		if (isCurrent() && !job.result) {
			throw new GenerationError("The provider returned no image. Try a different prompt or model.");
		}
	} finally {
		signal.removeEventListener("abort", cancel);

		for (const release of releases) {
			release();
		}
	}
}

async function prepareGenerationBody(job, signal, releases) {
	// Base64 exists only while preparing/submitting the request, never throughout generation.
	const images = [];

	for (const id of job.payload.images) {
		const prepared = await deriveAsset(id, { max: job.referenceResolution || 0 }, signal);

		releases.push(retainAsset(prepared));
		images.push(await imageDataURL(prepared, signal));
	}

	signal.throwIfAborted();

	return JSON.stringify({
		...job.payload,
		images: images,
	});
}

async function fetchUsage() {
	const seq = ++usageSeq;

	try {
		const data = await requestJSON("/-/usage");

		if (!UsageTypes.every(type => Number.isFinite(data[type]))) {
			throw new Error("The server returned incomplete usage data.");
		}

		if (seq === usageSeq) {
			currentUsageData = data;

			$usageError.textContent = "";

			updateUsageDisplay();
		}
	} catch (err) {
		if (seq === usageSeq) {
			currentUsageData = null;

			$usageDisplay.textContent = "Retry usage";
			$usageDisplay.title = "Refresh usage";
			$usageError.textContent = `Could not load usage: ${errorMessage(err)}`;
		}
	}
}

async function loadData() {
	modelsReady = false;

	updateGenerateButton();

	$retryModels.hidden = true;
	$modelError.textContent = "";

	try {
		const data = await requestJSON("/-/data");

		if (data.version != null) {
			$appVersion.textContent = data.version;
			$appVersion.title = `Paws ${$appVersion.textContent}`;
		}

		if (data.auth && !data.authenticated) {
			$authentication.classList.add("open");

			return;
		}

		for (const job of jobs) {
			if (job.status === "pending" && job.streamKey && !executions.has(job.id)) {
				executeGeneration(job);

				gallery.invalidate(job.id);
			}
		}

		if (!Array.isArray(data.models) || !data.models.length) {
			throw new Error("No image models are available.");
		}

		$model.replaceChildren();

		const existingDropdown = $model.nextElementSibling;

		if (existingDropdown?.classList.contains("dropdown")) {
			existingDropdown.remove();
		}

		if (data.models && data.models.length > 0) {
			modelsData = data.models;

			for (const model of data.models) {
				const option = document.createElement("option");

				option.value = model.id;
				option.textContent = model.name;

				if (model.author) {
					option.dataset.icon = `/icons/${model.author}.svg`;
				}

				if (model.pricing) {
					const getPriceClass = price => {
						if (price > 0.12) {
							return "expensive";
						}

						if (price <= 0) {
							return "free";
						}

						if (price <= 0.08) {
							return "cheap";
						}

						return "normal";
					};

					option.priceBadges = [];

					for (const tier of [1, 2, 4, 8]) {
						const price = model.pricing[`k_${tier}`];

						if (price == null) {
							continue;
						}

						option.priceBadges.push({
							className: getPriceClass(price),
							label: `${tier}K: ${formatMoney(price)}`,
						});
					}
				}

				$model.appendChild(option);
			}
		}

		const savedModel = load("model");

		if (savedModel && modelsData.some(model => model.id === savedModel)) {
			$model.value = savedModel;
		}

		const favorites = load("favorites", []);

		const modelDropdown = dropdown($model, favorites);

		modelDropdown.switchTab(load("modelTab", "all") === "favorites" ? "favorites" : "all");

		$model.addEventListener("favorite", event => {
			store("favorites", event.detail);
		});

		updateAvailableOptions();

		modelsReady = true;

		updateGenerateButton();

		fetchUsage();
	} catch (err) {
		$modelError.textContent = `Could not load models: ${errorMessage(err)}`;
		$retryModels.hidden = false;

		updateResolutionEstimate();
	}
}

$retryModels.addEventListener("click", loadData);

async function login() {
	const username = $username.value.trim(),
		password = $password.value.trim();

	if (!username || !password) {
		throw new Error("Enter both a username and a password.");
	}

	const data = await requestJSON("/-/auth", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			username: username,
			password: password,
		}),
	});

	if (!data.authenticated) {
		throw new Error("Authentication failed. Check your username and password.");
	}
}

$usageDisplay.addEventListener("click", event => {
	if (!currentUsageData) {
		fetchUsage();

		return;
	}

	if (event.button === 0) {
		const idx = UsageTypes.indexOf(currentUsageType);

		currentUsageType = UsageTypes[(idx + 1) % UsageTypes.length];

		store("usageType", currentUsageType);

		updateUsageDisplay();
	}
});

$usageDisplay.addEventListener("auxclick", event => {
	if (event.button === 1) {
		fetchUsage();
	}
});

$login.addEventListener("click", async () => {
	$authentication.classList.remove("errored");
	$authentication.classList.add("loading");

	try {
		await login();

		$authentication.classList.remove("open");

		await loadData();
	} catch (err) {
		$authError.textContent = errorMessage(err);

		$authentication.classList.add("errored");

		$password.value = "";
	}

	$authentication.classList.remove("loading");
});

$username.addEventListener("input", () => {
	$authentication.classList.remove("errored");
});

$password.addEventListener("input", () => {
	$authentication.classList.remove("errored");
});

function chooseReferenceFiles(target = null) {
	uploadTarget = target;
	$fileInput.click();
}

$addRefBtn.addEventListener("click", () => chooseReferenceFiles());

$fileInput.addEventListener("cancel", () => {
	uploadTarget = null;
});

$fileInput.addEventListener("change", event => {
	addReferenceImages([...event.target.files], uploadTarget);

	uploadTarget = null;

	$fileInput.value = "";
});

function isRefReorderDrag(dataTransfer) {
	return Array.from(dataTransfer?.types || []).includes("application/paws-ref-sort");
}

function isOverReferenceImages(target) {
	return target instanceof Element && Boolean(target.closest("#reference-images"));
}

function isImageDrop(dataTransfer) {
	if (!dataTransfer) {
		return false;
	}

	const types = Array.from(dataTransfer.types);

	return types.includes("Files") || types.includes("application/paws-asset") || types.includes("application/paws-result-image") || types.includes("application/paws-reference-image");
}

function startAssetDrag(event, id) {
	releaseDrag?.();

	draggedImageSource = id;
	releaseDrag = retainAsset(id);

	event.dataTransfer.setData("application/paws-asset", id);
}

function setPageDragOver(active, target = null) {
	document.body.classList.toggle("drag-over", active);

	$refImagesContainer.classList.toggle("drag-over", active);
	$refImagesContainer.querySelector(".ref-placeholder.drag-over")?.classList.remove("drag-over");
	target?.closest?.(".ref-placeholder")?.classList.add("drag-over");
}

function clearPageDragOver() {
	pageDragDepth = 0;
	setPageDragOver(false);
}

document.addEventListener("dragenter", event => {
	if (isRefReorderDrag(event.dataTransfer) && isOverReferenceImages(event.target)) {
		return;
	}

	if (!isImageDrop(event.dataTransfer)) {
		return;
	}

	pageDragDepth++;

	setPageDragOver(true, event.target);
});

document.addEventListener("dragover", event => {
	if (isRefReorderDrag(event.dataTransfer) && isOverReferenceImages(event.target)) {
		return;
	}

	if (!isImageDrop(event.dataTransfer)) {
		return;
	}

	event.preventDefault();
	event.dataTransfer.dropEffect = "copy";
});

document.addEventListener("dragleave", event => {
	if (!isImageDrop(event.dataTransfer)) {
		return;
	}

	if (!event.relatedTarget) {
		clearPageDragOver();

		return;
	}

	pageDragDepth = Math.max(0, pageDragDepth - 1);

	if (pageDragDepth === 0) {
		setPageDragOver(false);
	}
});

document.addEventListener("drop", async event => {
	clearPageDragOver();

	if (isRefReorderDrag(event.dataTransfer) && isOverReferenceImages(event.target)) {
		return;
	}

	const internal = event.dataTransfer?.getData("application/paws-asset"),
		target = event.target.closest?.(".ref-placeholder")?.__refItem;

	if (internal || draggedImageSource) {
		event.preventDefault();

		const id = internal || draggedImageSource;

		if (!isAssetId(id)) {
			return;
		}

		const release = retainAsset(id);

		try {
			await addReferenceImages([id], target);
		} finally {
			release();
		}

		return;
	}

	const data = event.dataTransfer?.getData("text/plain"),
		files = [...(event.dataTransfer?.files || [])],
		hasImageFiles = files.some(file => file.type.startsWith("image/")),
		source = data?.startsWith("data:image") ? data : null;

	if (!hasImageFiles && !source) {
		return;
	}

	event.preventDefault();

	if (source) {
		await addReferenceImages([source], target);

		return;
	}

	await addReferenceImages(files, target);
});

document.addEventListener("dragend", () => {
	releaseDrag?.();
	releaseDrag = null;

	draggedImageSource = null;

	clearPageDragOver();
});

window.addEventListener("blur", clearPageDragOver);

// Some browsers deliver beforeunload before they announce a browser-initiated reload.
let reloadIntent = null;

window.addEventListener("keydown", event => {
	const shortcut = event.key === "F5" || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "r");

	reloadIntent = event.isTrusted && !event.altKey && shortcut ? event : null;
});

window.navigation?.addEventListener("navigate", event => {
	reloadIntent = event.navigationType === "reload" ? event : null;
});

window.addEventListener("beforeunload", event => {
	const intent = reloadIntent;
	reloadIntent = null;

	if (!executions.size) {
		return;
	}

	if (intent && !intent.defaultPrevented && !intent.signal?.aborted && performance.now() - intent.timeStamp < 1000) {
		return;
	}

	event.preventDefault();
	event.returnValue = "";
});

document.addEventListener("paste", async event => {
	const imageFiles = [...(event.clipboardData?.files || [])].filter(file => file.type.startsWith("image/"));

	if (!imageFiles.length) {
		for (const item of event.clipboardData?.items || []) {
			const file = item.type.startsWith("image/") && item.getAsFile();

			if (file) {
				imageFiles.push(file);
			}
		}
	}

	if (imageFiles.length > 0) {
		event.preventDefault();

		await addReferenceImages(imageFiles, event.target.closest?.(".ref-placeholder")?.__refItem);
	}
});

let isApplyingPreset = false;

$composerTabs.forEach(tab => {
	tab.addEventListener("click", () => {
		setComposerPane(tab.dataset.pane);
	});
});

$useDefaultSystem.addEventListener("change", event => {
	useDefaultSys = event.target.checked;

	store("useDefaultSystem", useDefaultSys);

	if (useDefaultSys) {
		if ($systemMessage.value !== SystemPrompt && $systemMessage.value.trim() !== "") {
			store("customSystem", $systemMessage.value);
		}

		$systemMessage.value = SystemPrompt;
		$systemMessage.disabled = true;
		$systemMessage.style.opacity = "0.5";
	} else {
		$systemMessage.value = load("customSystem", "");
		$systemMessage.disabled = false;
		$systemMessage.style.opacity = "1";
	}

	store("system", $systemMessage.value);

	updateResolutionEstimate();

	if (!isApplyingPreset) {
		syncPresetSelection();
	}
});

$systemMessage.addEventListener("input", () => {
	updateResolutionEstimate();

	if (!useDefaultSys) {
		store("customSystem", $systemMessage.value);
		store("system", $systemMessage.value);
	}

	if (!isApplyingPreset) {
		syncPresetSelection();
	}
});

$prompt.addEventListener("input", () => {
	updateResolutionEstimate();

	store("prompt", $prompt.value);

	if (!isApplyingPreset) {
		syncPresetSelection();
	}
});

$prompt.addEventListener("keydown", event => {
	if (event.key === "Enter" && !event.shiftKey) {
		event.preventDefault();

		startGenerationJob();
	}
});

$model.addEventListener("change", () => {
	store("model", $model.value);

	updateAvailableOptions();
});

$model.addEventListener("tab", event => {
	if (event.detail === "all" || event.detail === "favorites") {
		store("modelTab", event.detail);
	}
});

$resolution.addEventListener("change", () => {
	store("resolution", $resolution.value);

	updateResolutionEstimate();
});

$aspectRatio.addEventListener("change", () => {
	store("aspect", $aspectRatio.value);

	updateResolutionEstimate();
});

$quality.addEventListener("change", () => {
	store("quality", $quality.value);

	updateResolutionEstimate();
});

$maxRefResolution.addEventListener("change", () => {
	store("maxRefResolution", $maxRefResolution.value);

	updateResolutionEstimate();
});

$generateBtn.addEventListener("click", () => startGenerationJob());

$fullImage.addEventListener("pointerdown", event => {
	if (event.button !== 0 || event.pointerType === "touch" || imageZoomPointerId !== null || !$fullImage.naturalWidth) {
		return;
	}

	event.preventDefault();

	imageZoomPointerId = event.pointerId;

	$fullImage.setPointerCapture(event.pointerId);

	$imageZoom.classList.remove("hidden");

	updateImageZoom(event);
});

$fullImage.addEventListener("pointermove", event => {
	if (event.pointerId !== imageZoomPointerId) {
		return;
	}

	if (!(event.buttons & 1)) {
		stopImageZoom();

		return;
	}

	updateImageZoom(event);
});

for (const eventName of ["pointerup", "pointercancel", "lostpointercapture"]) {
	$fullImage.addEventListener(eventName, event => {
		if (event.pointerId === imageZoomPointerId) {
			stopImageZoom();
		}
	});
}

$fullImage.addEventListener("dragstart", event => event.preventDefault());

window.addEventListener("blur", stopImageZoom);

$imageModal.querySelector(".background").addEventListener("click", closeImageModal);

$closeImageModal.addEventListener("click", closeImageModal);

$cropModal.querySelector(".background").addEventListener("click", closeCropModal);

$closeCropModal.addEventListener("click", closeCropModal);

$resizeModal.querySelector(".background").addEventListener("click", closeResizeModal);
$cancelResizeBtn.addEventListener("click", closeResizeModal);
$resizeWidth.addEventListener("input", () => updateResizeDimensions($resizeWidth));
$resizeHeight.addEventListener("input", () => updateResizeDimensions($resizeHeight));
$resizePercent.addEventListener("input", applyResizePercentage);

$resizeModal.addEventListener("keydown", event => {
	if (event.key !== "Tab") {
		return;
	}

	const controls = $resizeForm.querySelectorAll("input:not(:disabled), button:not(:disabled)"),
		first = controls[0],
		last = controls[controls.length - 1];

	if (event.shiftKey && document.activeElement === first) {
		event.preventDefault();

		last.focus();
	} else if (!event.shiftKey && document.activeElement === last) {
		event.preventDefault();

		first.focus();
	}
});

$resizeForm.addEventListener("submit", async event => {
	event.preventDefault();

	const state = resizeState;

	if (!state || $applyResizeBtn.disabled || !$resizeForm.reportValidity()) {
		return;
	}

	const item = state.item,
		max = state.max < Math.max(state.width, state.height) ? state.max : 0;

	$applyResizeBtn.disabled = true;
	$resizeWidth.disabled = true;
	$resizeHeight.disabled = true;
	$resizePercent.disabled = true;

	$resizeModal.classList.add("loading");
	$resizeModal.classList.remove("errored");

	try {
		const result = await deriveAsset(item.original, {
			crop: item.crop,
			...imageAdjustments(item),
			max: max,
			format: max || item.crop || hasImageAdjustments(item) ? "image/png" : undefined
		}, state.controller.signal);

		if (resizeState !== state || !referenceImages.includes(item)) {
			return;
		}

		item.resizeMax = max;
		item.processed = result;

		closeResizeModal();
		renderReferenceImages();

		$refImagesContainer.querySelectorAll(".ref-img-wrapper")[referenceImages.indexOf(item)]?.querySelector(".resize-ref-btn")?.focus();
	} catch (error) {
		if (resizeState === state && error.name !== "AbortError") {
			$resizeError.textContent = "Could not resize the image. Please try again.";
			$resizeModal.classList.add("errored");
		}
	} finally {
		if (resizeState === state) {
			$resizeModal.classList.remove("loading");
			$applyResizeBtn.disabled = false;
			$resizeWidth.disabled = false;
			$resizeHeight.disabled = false;
			$resizePercent.disabled = false;
		}
	}
});

$stitchGuides.addEventListener("change", () => {
	$stitchGuidesHint.hidden = !$stitchGuides.checked;

	renderCropPreview();
});

$cropTabs.forEach(tab => {
	tab.addEventListener("click", () => selectCropTab(tab));

	tab.addEventListener("keydown", event => {
		const tabs = Array.from($cropTabs).filter(button => !button.hidden),
			index = tabs.indexOf(tab);

		let next = index;

		switch (event.key) {
			case "ArrowLeft":
				next = (index + tabs.length - 1) % tabs.length;

				break;
			case "ArrowRight":
				next = (index + 1) % tabs.length;

				break;
			case "Home":
				next = 0;

				break;
			case "End":
				next = tabs.length - 1;

				break;
			default:
				return;
		}

		event.preventDefault();

		selectCropTab(tabs[next]);
		tabs[next].focus();
	});
});

$cropModal.addEventListener("keydown", event => {
	if (event.key !== "Tab") {
		return;
	}

	const controls = Array.from($cropModal.querySelectorAll("button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex='0']")).filter(control => control.tabIndex >= 0 && !control.closest("[hidden]")),
		first = controls[0],
		last = controls[controls.length - 1];

	if (event.shiftKey && document.activeElement === first) {
		event.preventDefault();
		last.focus();
	} else if (!event.shiftKey && document.activeElement === last) {
		event.preventDefault();
		first.focus();
	}
});

$clearCropBtn.addEventListener("click", () => {
	commitCropHistory();
	crop = { x: 0, y: 0, width: 1, height: 1 };

	resetCropAspect();
	renderCropSelection();
	commitCropHistory();
});

$resetCropBtn.addEventListener("click", () => {
	if (!cropItem && !cropJob) {
		return;
	}

	resetCropTab("all");
});

$cropModal.querySelectorAll("[data-reset-tab]").forEach(button => {
	button.addEventListener("click", () => resetCropTab(button.dataset.resetTab));
});

$cropModal.querySelectorAll("[data-crop-transform]").forEach(button => {
	button.addEventListener("click", () => transformCrop(button.dataset.cropTransform));
});

$cropUndo.addEventListener("click", () => moveCropHistory(-1));
$cropRedo.addEventListener("click", () => moveCropHistory(1));

$cropModal.addEventListener("keydown", event => {
	const undo = event.key.toLowerCase() === "z",
		redo = event.key.toLowerCase() === "y",
		textInput = event.target.matches('input:not([type="range"], [type="checkbox"]), textarea, [contenteditable="true"]');

	if (!(event.ctrlKey || event.metaKey) || event.altKey || textInput || (!undo && !redo)) {
		return;
	}

	event.preventDefault();

	moveCropHistory(redo || event.shiftKey ? 1 : -1);
});

$cropCompare.addEventListener("pointerdown", event => {
	if (event.button !== 0) {
		return;
	}

	$cropCompare.setPointerCapture(event.pointerId);

	setCropComparing(true);
});

for (const eventName of ["pointerup", "pointercancel", "lostpointercapture", "blur"]) {
	$cropCompare.addEventListener(eventName, () => setCropComparing(false));
}

$cropCompare.addEventListener("keydown", event => {
	if (event.key === " " || event.key === "Enter") {
		event.preventDefault();

		if (!event.repeat) {
			setCropComparing(true);
		}
	}
});

$cropCompare.addEventListener("keyup", event => {
	if (event.key === " " || event.key === "Enter") {
		event.preventDefault();

		setCropComparing(false);
	}
});

window.addEventListener("blur", () => setCropComparing(false));

document.addEventListener("visibilitychange", () => {
	if (document.hidden) {
		setCropComparing(false);
	}
});

$applyCropBtn.addEventListener("click", async () => {
	if ((!cropItem && !cropJob) || !crop) {
		return;
	}

	$cropModal.classList.add("loading");

	const selection = crop.x === 0 && crop.y === 0 && crop.width === 1 && crop.height === 1 ? undefined : { ...crop },
		adjustments = readCropAdjustments(),
		session = cropSession,
		job = cropJob,
		item = cropItem,
		signal = cropController.signal,
		original = job ? job.originalResult || job.result : item.original,
		stitch = stitchPreview ? { index: stitchPreview.index, feather: $stitchFeather.valueAsNumber } : undefined,
		hasEdits = Boolean(selection || stitch || Object.values(adjustments).some(Boolean) || item?.resizeMax),
		edits = {
			crop: selection,
			stitch: stitch && { reference: stitchPreview.reference, feather: stitch.feather },
			...adjustments,
			max: item?.resizeMax || 0,
			format: "image/png",
		};

	$applyCropBtn.disabled = true;

	try {
		const result = hasEdits ? await deriveAsset(original, edits, signal) : original;

		if (job) {
			if (session !== cropSession || !jobs.includes(job)) {
				return;
			}

			job.result = result;
			job.crop = selection;
			job.stitch = stitch;

			Object.assign(job, adjustments);

			if (result === original) {
				delete job.originalResult;
			} else {
				job.originalResult = original;
			}

			gallery.invalidate(job.id);
			saveJobs();
		} else {
			if (session !== cropSession || !referenceImages.includes(item)) {
				return;
			}

			item.crop = selection;
			item.processed = result;

			Object.assign(item, adjustments);

			renderReferenceImages();
		}

		closeCropModal();
	} catch (error) {
		if (error.name !== "AbortError") {
			console.error("Failed to edit image", error);

			alert(`Could not apply the image edits: ${errorMessage(error)}`);
		}
	} finally {
		if (session === cropSession) {
			$cropModal.classList.remove("loading");
			updateCropApply();
		}
	}
});

$cropSliders.forEach(input => {
	const label = input.labels[0],
		heading = document.createElement("div"),
		reset = document.createElement("button"),
		name = label.querySelector("span").textContent;

	heading.className = "crop-adjustment-heading";
	reset.id = `${input.id}-reset`;
	reset.type = "button";
	reset.className = "crop-slider-reset";
	reset.textContent = "Reset";
	reset.title = `Reset ${name.toLowerCase()}`;
	reset.disabled = Number(input.value) === Number(input.defaultValue);
	reset.setAttribute("aria-label", reset.title);

	label.before(heading);
	heading.append(label, reset);

	reset.addEventListener("click", () => {
		commitCropHistory();

		input.value = input.defaultValue;

		input.dispatchEvent(new Event("input", { bubbles: true }));
		input.dispatchEvent(new Event("change", { bubbles: true }));
	});

	input.addEventListener("input", () => {
		updateCropAdjustments();

		$cropUndo.disabled = false;

		cancelAnimationFrame(cropPreviewFrame);

		cropPreviewFrame = requestAnimationFrame(renderCropPreview);
	});
	input.addEventListener("change", commitCropHistory);
});

document.querySelectorAll('input[type="range"]').forEach(input => {
	input.addEventListener("wheel", stepRangeWithWheel, { passive: false });
});

$cropAspectMode.addEventListener("change", () => {
	updateCropAspectRatio();
	commitCropHistory();
});

$cropRatioWidth.addEventListener("input", updateCropAspectRatio);
$cropRatioHeight.addEventListener("input", updateCropAspectRatio);
$cropRatioWidth.addEventListener("change", commitCropHistory);
$cropRatioHeight.addEventListener("change", commitCropHistory);

$cropStage.addEventListener("pointerdown", event => {
	if (!crop || cropComparing || event.button !== 0 || $cropStage.classList.contains("crop-stage-readonly") || event.target.closest(".crop-selection")) {
		return;
	}

	const bounds = $cropStage.getBoundingClientRect(),
		startX = clamp((event.clientX - bounds.left) / bounds.width, 0, 1),
		startY = clamp((event.clientY - bounds.top) / bounds.height, 0, 1);

	cropDrag = {
		type: "create",
		startCrop: { x: startX, y: startY, width: 0, height: 0 },
		pointerX: event.clientX,
		pointerY: event.clientY
	};

	$cropStage.setPointerCapture(event.pointerId);

	renderCropSelection();
});

$cropSelection.addEventListener("pointerdown", event => {
	if (!crop || cropComparing || event.button !== 0 || $cropStage.classList.contains("crop-stage-readonly")) {
		return;
	}

	const handle = event.target.dataset.handle;

	cropDrag = {
		type: handle ? "resize" : "move",
		handle: handle,
		startCrop: { ...crop },
		startX: event.clientX,
		startY: event.clientY,
		pointerX: event.clientX,
		pointerY: event.clientY
	};

	$cropStage.setPointerCapture(event.pointerId);

	event.stopPropagation();
});

function updateCropDrag(event) {
	if (!cropDrag || !crop) {
		return;
	}

	cropDrag.pointerX = event.clientX;
	cropDrag.pointerY = event.clientY;

	const bounds = $cropStage.getBoundingClientRect(),
		x = clamp((event.clientX - bounds.left) / bounds.width, 0, 1),
		y = clamp((event.clientY - bounds.top) / bounds.height, 0, 1),
		ratio = event.shiftKey ? cropOriginalRatio / cropFrameRatio() : cropAspectRatio;

	if (cropDrag.type === "create") {
		const start = cropDrag.startCrop;

		if (x === start.x && y === start.y) {
			return;
		}

		const handle = `${y < start.y || start.y === 1 ? "n" : "s"}${x < start.x || start.x === 1 ? "w" : "e"}`;

		crop = resizeCrop(start, handle, x, y, ratio);
	} else if (cropDrag.type === "move") {
		const start = cropDrag.startCrop,
			dx = (event.clientX - cropDrag.startX) / bounds.width,
			dy = (event.clientY - cropDrag.startY) / bounds.height;

		crop.x = clamp(start.x + dx, 0, 1 - start.width);
		crop.y = clamp(start.y + dy, 0, 1 - start.height);
	} else {
		crop = resizeCrop(cropDrag.startCrop, cropDrag.handle, x, y, ratio);
	}

	renderCropSelection();
}

function updateCropShift(event) {
	if (event.key !== "Shift" || event.repeat || !cropDrag) {
		return;
	}

	updateCropDrag({
		clientX: cropDrag.pointerX,
		clientY: cropDrag.pointerY,
		shiftKey: event.type === "keydown"
	});
}

$cropStage.addEventListener("pointermove", updateCropDrag);
$cropModal.addEventListener("keydown", updateCropShift);
$cropModal.addEventListener("keyup", updateCropShift);

$cropStage.addEventListener("pointerup", () => {
	cropDrag = null;

	commitCropHistory();
});

$cropStage.addEventListener("pointercancel", () => {
	cropDrag = null;

	commitCropHistory();
});

$comparisonRange.addEventListener("input", updateComparisonPosition);

$comparisonReferenceSelect.addEventListener("change", () => {
	bindImage($comparisonBefore, $comparisonReferenceSelect.value);
});

function closeComparisonModal() {
	$comparisonModal.classList.remove("open");

	releaseImage($comparisonBefore);
	releaseImage($comparisonAfter);
}

$comparisonModal.querySelector(".background").addEventListener("click", closeComparisonModal);
$closeComparisonModal.addEventListener("click", closeComparisonModal);

resDropdown = dropdown($resolution);
aspectDropdown = dropdown($aspectRatio);
qualityDropdown = dropdown($quality);
dropdown($maxRefResolution);

if (referenceImages.length > 0) {
	renderReferenceImages();
}

for (const job of jobs) {
	if (job.status === "errored" && job.streamKey) {
		if (Date.now() - (job.startedAt + job.duration) < StreamGrace) {
			job.status = "pending";
			job.error = null;
			job.duration = null;
		} else {
			forgetStream(job);
		}
	}

	if (job.status === "pending" && !job.streamKey) {
		job.status = "errored";
		job.error = "The page reloaded before generation finished. Retry to start again.";
	}
}

gallery = new Gallery($grid, () => jobs, job => {
	const ui = createJobDOM(job);

	setupJobUI(ui, job);

	return ui;
});

await loadData();
saveJobs();

function normalizePresetOrder() {
	const names = presets.map(preset => preset.name);

	presetOrder = presetOrder.filter(name => names.includes(name));

	for (const name of names) {
		if (!presetOrder.includes(name)) {
			presetOrder.push(name);
		}
	}
}

function sortPresetsByOrder(list = []) {
	normalizePresetOrder();

	const orderMap = new Map(presetOrder.map((name, index) => [name, index]));

	return [...list].sort((a, b) => {
		const aIdx = orderMap.has(a.name) ? orderMap.get(a.name) : Number.MAX_SAFE_INTEGER,
			bIdx = orderMap.has(b.name) ? orderMap.get(b.name) : Number.MAX_SAFE_INTEGER;

		if (aIdx !== bIdx) {
			return aIdx - bIdx;
		}

		return a.name.localeCompare(b.name);
	});
}

function snapshotCurrentPresetState(name = "") {
	return {
		name: name,
		prompt: $prompt.value.trim(),
		system: useDefaultSys ? $systemMessage.value.trim() : $systemMessage.value.trim() || "",
		useDefaultSystem: useDefaultSys,
	};
}

function renderPresets(selectedName = "") {
	$presetSelect.innerHTML = '<option value="" disabled selected>Load Preset...</option>';

	if (unsavedPreset) {
		const unsavedOption = document.createElement("option");

		unsavedOption.value = "__preset__";
		unsavedOption.textContent = "unsaved*";
		unsavedOption.dataset.noFavorite = "";

		$presetSelect.appendChild(unsavedOption);
	}

	sortPresetsByOrder(presets).forEach(preset => {
		const option = document.createElement("option");

		option.value = preset.name;
		option.textContent = preset.name;

		$presetSelect.appendChild(option);
	});

	if (selectedName) {
		$presetSelect.value = selectedName;
		$deletePresetBtn.disabled = selectedName === "__preset__";
	} else {
		$presetSelect.value = "";
		$deletePresetBtn.disabled = true;
	}

	dropdown($presetSelect, { reorderable: true });
}

function applyPreset(preset) {
	if (!preset) {
		return;
	}

	isApplyingPreset = true;

	try {
		if (preset.useDefaultSystem !== undefined) {
			$useDefaultSystem.checked = preset.useDefaultSystem;

			useDefaultSys = preset.useDefaultSystem;

			store("useDefaultSystem", useDefaultSys);

			if (useDefaultSys) {
				$systemMessage.value = SystemPrompt;
				$systemMessage.disabled = true;
				$systemMessage.style.opacity = "0.5";

				store("system", SystemPrompt);
			} else {
				const customSys = preset.system || "";

				$systemMessage.value = customSys;
				$systemMessage.disabled = false;
				$systemMessage.style.opacity = "1";

				store("customSystem", customSys);
				store("system", customSys);
			}
		}

		if (preset.prompt !== undefined) {
			$prompt.value = preset.prompt;

			store("prompt", preset.prompt);
		}
	} finally {
		isApplyingPreset = false;
	}
}

function findMatchingPreset() {
	const current = snapshotCurrentPresetState();

	return presets.find(preset =>
		preset.prompt === current.prompt &&
		preset.system === current.system &&
		preset.useDefaultSystem === current.useDefaultSystem
	);
}

function syncPresetSelection(refresh = false) {
	if (!$presetSelect) {
		return;
	}

	const match = findMatchingPreset(),
		selectedName = match?.name || "";

	activePresetName = selectedName;

	if (refresh) {
		renderPresets(selectedName);

		return;
	}

	if (match) {
		$presetSelect.value = match.name;

		if ($deletePresetBtn) {
			$deletePresetBtn.disabled = false;
		}

		return;
	}

	$presetSelect.value = "";

	if ($deletePresetBtn) {
		$deletePresetBtn.disabled = true;
	}
}

$presetSelect.addEventListener("reorder", event => {
	presetOrder = event.detail;

	store("presetOrder", presetOrder);
});

$presetSelect.addEventListener("change", () => {
	const selectedName = $presetSelect.value;

	if (selectedName) {
		if (selectedName === "__preset__") {
			applyPreset(unsavedPreset);

			activePresetName = "";
			unsavedPreset = null;

			renderPresets("");

			return;
		}

		if (selectedName !== "__preset__" && !activePresetName) {
			unsavedPreset = snapshotCurrentPresetState("unsaved*");
		}

		const preset = selectedName === "__preset__" ? unsavedPreset : presets.find(p => p.name === selectedName);

		applyPreset(preset);

		activePresetName = selectedName;

		$deletePresetBtn.disabled = selectedName === "__preset__";
	} else {
		activePresetName = "";

		$deletePresetBtn.disabled = true;
	}

	renderPresets(selectedName);
});

$savePresetBtn.addEventListener("click", () => {
	const selectedPresetName = $presetSelect.value === "__preset__" ? "" : $presetSelect.value;

	$presetNameInput.value = selectedPresetName || "";

	$savePresetError.textContent = "";
	$savePresetModal.classList.remove("errored");

	const exists = presets.some(p => p.name.toLowerCase() === $presetNameInput.value.trim().toLowerCase());

	$confirmSavePresetBtn.textContent = exists ? "Override" : "Save";

	$savePresetModal.classList.add("open");

	$presetNameInput.focus();
});

$presetNameInput.addEventListener("input", () => {
	const name = $presetNameInput.value.trim(),
		exists = presets.some(p => p.name.toLowerCase() === name.toLowerCase());

	$confirmSavePresetBtn.textContent = exists ? "Override" : "Save";

	$savePresetModal.classList.remove("errored");
	$savePresetError.textContent = "";
});

$cancelSavePresetBtn.addEventListener("click", () => {
	$savePresetModal.classList.remove("open");
});

$savePresetModal.querySelector(".background").addEventListener("click", () => {
	$savePresetModal.classList.remove("open");
});

$confirmSavePresetBtn.addEventListener("click", () => {
	const name = $presetNameInput.value.trim();

	if (!name) {
		$savePresetError.textContent = "Please enter a preset name.";

		$savePresetModal.classList.add("errored");

		return;
	}

	const currentSetup = snapshotCurrentPresetState(name);

	const existingIndex = presets.findIndex(p => p.name.toLowerCase() === name.toLowerCase());

	if (existingIndex > -1) {
		const previousName = presets[existingIndex].name;

		presets[existingIndex] = currentSetup;

		if (previousName !== name) {
			presetOrder = presetOrder.map(orderName => (orderName === previousName ? name : orderName));
		}
	} else {
		presets.push(currentSetup);

		if (!presetOrder.includes(name)) {
			presetOrder.push(name);
		}
	}

	store("presets", presets);
	store("settingsPresets", presets);
	store("presetOrder", presetOrder);

	activePresetName = name;

	renderPresets(name);

	$savePresetModal.classList.remove("open");
});

$deletePresetBtn.addEventListener("click", () => {
	const selectedName = $presetSelect.value;

	if (!selectedName) {
		return;
	}

	if (confirm(`Are you sure you want to delete "${selectedName}"?`)) {
		presets = presets.filter(p => p.name !== selectedName);
		presetOrder = presetOrder.filter(name => name !== selectedName);

		store("presets", presets);
		store("settingsPresets", presets);
		store("presetOrder", presetOrder);

		activePresetName = "";

		renderPresets("");
	}
});

document.addEventListener("keydown", event => {
	if (event.key === "Escape") {
		closeJobMenus();

		if ($savePresetModal?.classList.contains("open")) {
			$savePresetModal.classList.remove("open");
		}

		if ($imageModal?.classList.contains("open")) {
			closeImageModal();
		}

		if ($comparisonModal?.classList.contains("open")) {
			closeComparisonModal();
		}

		if ($cropModal?.classList.contains("open")) {
			closeCropModal();
		}

		if ($resizeModal.classList.contains("open")) {
			closeResizeModal();
		}
	}
});

renderPresets();

syncPresetSelection();

setComposerPane(activeComposerPane, false);

$loader.classList.add("hidden");
