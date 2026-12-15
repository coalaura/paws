import { bindImage, releaseImage, releaseImages } from "./image-assets.js";
import { errorMessage } from "./request.js";
import { importAsset } from "./storage.js";

const LibraryBatchSize = 48;

function templateDialog(job, title) {
	const dialog = document.getElementById("template-dialog").content.querySelector("dialog").cloneNode(true),
		slots = dialog.querySelector(".template-slots");

	dialog.querySelector("h2").append(document.getElementById("template-icon").content.cloneNode(true), title);

	dialog.querySelector(".template-cancel").addEventListener("click", () => dialog.close());

	dialog.addEventListener("close", () => {
		releaseImages(dialog);

		dialog.remove();
	});

	// Keep drops and pastes in the dialog from adding references to the draft.
	for (const type of ["dragenter", "dragover", "dragleave", "drop", "paste"]) {
		dialog.addEventListener(type, event => {
			event.stopPropagation();
			event.preventDefault();
		});
	}

	for (const [index, id] of job.payload.images.entries()) {
		const slot = document.createElement("button"),
			image = document.createElement("img"),
			number = document.createElement("b");

		number.textContent = index + 1;
		image.alt = "Reference";
		image.draggable = false;

		bindImage(image, id, 256);

		slot.append(image, number, document.createElement("span"));
		slots.append(slot);
	}

	document.body.append(dialog);

	return dialog;
}

export function editTemplate(job, onSave) {
	const dialog = templateDialog(job, job.templateSlots ? "Edit template" : "Create template"),
		buttons = dialog.querySelectorAll(".template-slots button"),
		remove = dialog.querySelector(".template-remove"),
		apply = dialog.querySelector(".template-apply"),
		selected = new Set(job.templateSlots);

	dialog.querySelector("#template-description").textContent = "Select the reference images to replace each time you load this template.";
	dialog.querySelector(".template-picker").hidden = true;

	apply.textContent = "Save template";
	remove.hidden = !job.templateSlots;

	function update() {
		dialog.querySelector(".template-progress").textContent = `${selected.size} of ${buttons.length} selected`;

		buttons.forEach((button, index) => {
			button.setAttribute("aria-pressed", String(selected.has(index)));
			button.querySelector("span").textContent = selected.has(index) ? "Replace" : "Keep";
		});

		apply.disabled = !selected.size;
	}

	buttons.forEach((button, index) => {
		button.addEventListener("click", () => {
			if (selected.has(index)) {
				selected.delete(index);
			} else {
				selected.add(index);
			}

			update();
		});
	});

	remove.addEventListener("click", () => {
		if (confirm("Remove this template? The generation will stay in your gallery.")) {
			onSave([]);

			dialog.close();
		}
	});

	apply.addEventListener("click", () => {
		onSave([...selected].sort((left, right) => left - right));

		dialog.close();
	});

	update();

	dialog.showModal();
}

function imageSources(jobs, references) {
	const generated = new Set(),
		existing = new Set();

	for (const item of references) {
		existing.add(item.processed || item.original);
		existing.add(item.original);
	}

	for (const job of jobs) {
		if (job.status === "done" && job.result) {
			generated.add(job.result);
		}

		for (const id of job.payload.images || []) {
			existing.add(id);
		}
	}

	return {
		generated: [...generated],
		references: [...existing],
	};
}

function setupLibrary(dialog, sources, choose) {
	const tabs = dialog.querySelectorAll("[data-source]"),
		options = dialog.querySelector(".template-options"),
		observer = new IntersectionObserver(updatePreviews, { root: options, rootMargin: "120px 0px" });

	let source = sources.generated.length ? "generated" : "references";

	function selectImage(event) {
		choose(event.currentTarget.dataset.assetId);
	}

	function updatePreviews(entries) {
		for (const entry of entries) {
			const button = entry.target;

			if (!dialog.open || button.parentElement !== options) {
				continue;
			}

			const image = button.firstElementChild;

			if (!entry.isIntersecting) {
				releaseImage(image);

				continue;
			}

			bindImage(image, button.dataset.assetId, 256);

			if (button === options.lastElementChild) {
				appendBatch();
			}
		}
	}

	function appendBatch() {
		const images = sources[source],
			start = options.childElementCount,
			end = Math.min(start + LibraryBatchSize, images.length);

		for (let index = start; index < end; index++) {
			const button = document.createElement("button"),
				image = document.createElement("img");

			button.dataset.assetId = images[index];
			image.alt = `${source === "generated" ? "Generated image" : "Reference"} ${index + 1}`;
			image.draggable = false;

			button.append(image);
			button.addEventListener("click", selectImage);

			options.append(button);
			observer.observe(button);
		}
	}

	function render() {
		observer.disconnect();

		releaseImages(options);

		options.replaceChildren();
		options.scrollTop = 0;

		for (const tab of tabs) {
			tab.setAttribute("aria-pressed", String(tab.dataset.source === source));
		}

		if (!sources[source].length) {
			options.textContent = source === "generated" ? "No finished generations yet." : "No reference images yet.";

			return;
		}

		appendBatch();
	}

	for (const tab of tabs) {
		tab.querySelector("span").textContent = sources[tab.dataset.source].length;

		tab.addEventListener("click", () => {
			if (source !== tab.dataset.source) {
				source = tab.dataset.source;
				render();
			}
		});
	}

	dialog.addEventListener("close", () => observer.disconnect());

	render();
}

function setupUploads(dialog, importFiles) {
	const sources = dialog.querySelectorAll(".template-sources button"),
		upload = dialog.querySelector('[aria-controls="template-uploads"]'),
		dropzone = dialog.querySelector(".template-dropzone"),
		input = dialog.querySelector("input"),
		error = dialog.querySelector(".inline-error");

	function showSource(selected) {
		for (const button of sources) {
			const panel = dialog.querySelector(`#${button.getAttribute("aria-controls")}`);

			panel.hidden = button !== selected;
			button.setAttribute("aria-pressed", String(button === selected));
		}

		error.textContent = "";

		selected.focus();
	}

	for (const button of sources) {
		button.addEventListener("click", () => showSource(button));
	}

	if (/Mac|iPhone|iPad/.test(navigator.platform)) {
		dropzone.querySelector("kbd").textContent = "Cmd";
	}

	dropzone.addEventListener("click", () => input.click());

	input.addEventListener("change", () => {
		if (input.files.length) {
			showSource(upload);

			importFiles([...input.files]);
		}

		input.value = "";
	});

	dialog.addEventListener("dragover", event => {
		if (!event.dataTransfer.types.includes("Files") || dropzone.disabled) {
			event.dataTransfer.dropEffect = "none";

			return;
		}

		event.dataTransfer.dropEffect = "copy";

		if (!dialog.classList.contains("drag-over")) {
			showSource(upload);

			dialog.classList.add("drag-over");
		}
	});

	dialog.addEventListener("dragleave", event => {
		if (!dialog.contains(event.relatedTarget)) {
			dialog.classList.remove("drag-over");
		}
	});

	dialog.addEventListener("drop", event => {
		dialog.classList.remove("drag-over");

		showSource(upload);
		importFiles([...event.dataTransfer.files]);
	});

	dialog.addEventListener("paste", event => {
		const files = [...event.clipboardData.files].filter(file => file.type.startsWith("image/"));

		if (!files.length) {
			for (const item of event.clipboardData.items) {
				const file = item.type.startsWith("image/") && item.getAsFile();

				if (file) {
					files.push(file);
				}
			}
		}

		showSource(upload);
		importFiles(files);
	});
}

export function loadTemplate(job, jobs, references, onLoad) {
	const dialog = templateDialog(job, "Load template"),
		buttons = dialog.querySelectorAll(".template-slots button"),
		description = dialog.querySelector("#template-description"),
		library = dialog.querySelector("#template-library"),
		apply = dialog.querySelector(".template-apply"),
		dropzone = dialog.querySelector(".template-dropzone"),
		dropLabel = dropzone.querySelector("strong"),
		input = dialog.querySelector("input"),
		error = dialog.querySelector(".inline-error"),
		controller = new AbortController(),
		images = job.payload.images.slice();

	let active = job.templateSlots[0],
		available = 0,
		importing = false;

	dialog.querySelector(".template-remove").hidden = true;
	apply.textContent = "Load settings";

	function update() {
		const total = job.templateSlots.length;

		let ready = 0;

		for (const index of job.templateSlots) {
			if (images[index]) {
				ready++;
			}
		}

		available = total - ready + (images[active] ? 1 : 0);
		input.multiple = available > 1;
		dropLabel.textContent = available > 1 ? `Drop up to ${available} images here` : "Drop an image here";
		dialog.querySelector(".template-progress").textContent = `${ready} of ${total} ready`;

		buttons.forEach((button, index) => {
			const fixed = !job.templateSlots.includes(index);

			button.disabled = fixed || importing;
			button.setAttribute("aria-pressed", String(index === active));
			button.classList.toggle("ready", !fixed && Boolean(images[index]));
			button.querySelector("span").textContent = fixed ? "Fixed" : images[index] ? "Ready" : "Replace";
		});

		if (importing) {
			description.textContent = `Adding image for reference ${active + 1}...`;
		} else if (ready === total) {
			description.textContent = `All images ready. Load settings or change reference ${active + 1}.`;
		} else {
			description.textContent = `Choose an image for reference ${active + 1}.`;
		}

		library.inert = importing;
		dropzone.disabled = importing;
		apply.disabled = importing || ready < total;
	}

	function choose(id) {
		error.textContent = "";
		images[active] = id;

		bindImage(buttons[active].querySelector("img"), id, 256);

		active = job.templateSlots.find(index => !images[index]) ?? active;

		update();
	}

	async function importFiles(files) {
		if (importing) {
			return;
		}

		if (!files.length || files.some(file => !file.type.startsWith("image/"))) {
			error.textContent = "Choose, drop or paste an image file.";

			return;
		}

		if (files.length > available) {
			error.textContent = available === 1 ? "Choose one image for this reference." : `Choose up to ${available} images.`;

			return;
		}

		importing = true;
		error.textContent = "";

		update();

		try {
			for (const file of files) {
				const id = await importAsset(file, controller.signal);

				if (!dialog.open) {
					return;
				}

				choose(id);
			}
		} catch (reason) {
			error.textContent = `Could not add reference image: ${errorMessage(reason)}`;
		} finally {
			importing = false;

			if (dialog.open) {
				update();
			}
		}
	}

	for (const index of job.templateSlots) {
		images[index] = null;
		buttons[index].addEventListener("click", () => {
			error.textContent = "";
			active = index;
			update();
		});
	}

	setupLibrary(dialog, imageSources(jobs, references), choose);
	setupUploads(dialog, importFiles);

	dialog.addEventListener("close", () => controller.abort());

	apply.addEventListener("click", () => {
		onLoad(images);

		dialog.close();
	});

	update();

	dialog.showModal();
}
