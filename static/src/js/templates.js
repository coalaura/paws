import { bindImage, releaseImages } from "./image-assets.js";

export function editTemplate(job, onSave) {
	const dialog = document.getElementById("template-dialog").content.querySelector("dialog").cloneNode(true),
		slots = dialog.querySelector(".template-slots"),
		remove = dialog.querySelector(".template-remove"),
		apply = dialog.querySelector(".template-apply"),
		selected = new Set(job.templateSlots);

	dialog.querySelector("h2").append(document.getElementById("template-icon").content.cloneNode(true), job.templateSlots ? "Edit template" : "Create template");
	remove.hidden = !job.templateSlots;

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

		slot.addEventListener("click", () => {
			if (selected.has(index)) {
				selected.delete(index);
			} else {
				selected.add(index);
			}

			update();
		});
	}

	function update() {
		dialog.querySelector(".template-progress").textContent = `${selected.size} of ${slots.childElementCount} selected`;

		slots.querySelectorAll("button").forEach((button, index) => {
			button.setAttribute("aria-pressed", String(selected.has(index)));
			button.querySelector("span").textContent = selected.has(index) ? "Replace" : "Keep";
		});

		apply.disabled = !selected.size;
	}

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

	document.body.append(dialog);
	dialog.showModal();
}
