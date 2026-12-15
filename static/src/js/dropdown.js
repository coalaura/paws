function make(tag, ...classes) {
	const el = document.createElement(tag);

	for (const cls of classes) {
		if (cls) {
			el.classList.add(cls);
		}
	}

	return el;
}

class Dropdown {
	#_select;
	#_dropdown;
	#_options;
	#_selected;
	#_search;

	#all = {
		label: false,
		count: false,
		container: false,
	};
	#favorites = {
		label: false,
		count: false,
		container: false,
	};
	#tabData = {};

	#search = false;
	#multiple = false;
	#selected = false;
	#selectedValues = new Set();
	#options = [];
	#tabs = [];

	#activeTab = "all";
	#tabScroll = {};

	#favoriteOrder = [];
	#favoritesEnabled = false;
	#reorderable = false;

	#events = {};

	#dragState = {
		draggedOption: false,
		dropIndicator: false,
		container: false,
	};

	constructor(el, favorites = false, tabs = []) {
		if (el.__pawsDropdown) {
			el.__pawsDropdown.destroy();
		}

		el.__pawsDropdown = this;

		this.#_select = el;

		this.#search = "searchable" in el.dataset;
		this.#multiple = !!el.multiple || "multiple" in el.dataset;
		this.#tabs = Array.isArray(tabs) ? tabs : [];

		if (favorites && typeof favorites === "object" && !Array.isArray(favorites)) {
			this.#reorderable = !!favorites.reorderable;
			this.#favoritesEnabled = false;
			this.#favoriteOrder = [];
		} else {
			this.#favoritesEnabled = Array.isArray(favorites);
			this.#favoriteOrder = Array.isArray(favorites) ? [...favorites] : [];
		}

		const allowedTabs = this.#tabs.length ? new Set(this.#tabs) : null;

		this.#_select.querySelectorAll("option").forEach(option => {
			if (option.disabled && option.value === "") {
				return;
			}

			const classes = option.dataset.classes?.trim(),
				isFavorite = !!option.dataset.favorite,
				isDisabled = !!option.dataset.disabled,
				isNew = !!option.dataset.new,
				tabData = option.dataset.tabs?.trim();

			const optionTabs = tabData
				? tabData
						.split(",")
						.map(tab => tab.trim())
						.filter(Boolean)
						.filter(tab => !allowedTabs || allowedTabs.has(tab))
				: [];

			this.#options.push({
				value: option.value,
				label: option.textContent,

				title: option.title || "",
				classes: classes ? classes.split(",") : [],
				icon: option.dataset.icon,
				favorite: isFavorite,
				disabled: isDisabled,
				noFavorite: "noFavorite" in option.dataset,
				new: isNew,
				prices: option.priceBadges,
				tabs: optionTabs,

				search: searchable(option.textContent),
			});
		});

		this.#build();

		if (this.#options.length) {
			if (this.#multiple) {
				const values = Array.from(this.#_select.options)
					.filter(option => option.selected)
					.map(option => option.value);

				this.setValues(values, false);
			} else {
				this.#set(this.#_select.value);
			}
		}
	}

	#build() {
		// prepare and hide original select
		this.#_select.style.display = "none";

		const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");

		Object.defineProperty(this.#_select, "value", {
			configurable: true,
			get: () => {
				return descriptor.get.call(this.#_select);
			},
			set: value => {
				descriptor.set.call(this.#_select, value);

				this.#set(value);
			},
		});

		// dropdown
		this.#_dropdown = make("div", "dropdown", "open", this.#favoritesEnabled || this.#tabs.length ? "has-tabs" : "no-tabs", this.#options.length >= 9 ? "full-height" : "");

		// selected item
		this.#_selected = make("div", "selected");

		this.#_selected.addEventListener("click", event => {
			event.stopPropagation();

			this.#toggleDropdownOpen();
		});

		this.#_dropdown.addEventListener("click", event => {
			if (event.target !== this.#_dropdown) {
				return;
			}

			this.#toggleDropdownOpen();
		});

		this.#_dropdown.appendChild(this.#_selected);

		// content
		const _content = make("div", "cont");

		this.#_dropdown.appendChild(_content);

		// tabs wrapper
		const _tabs = make("div", "tabs");

		_content.appendChild(_tabs);

		// option wrapper
		this.#_options = make("div", "opts");

		_content.appendChild(this.#_options);

		// default tab
		this.#all.label = make("div", "tab-title", "active");

		this.#all.label.textContent = "All";

		_tabs.appendChild(this.#all.label);

		this.#all.count = make("sup", "count");

		this.#all.count.textContent = this.#options.length;

		this.#all.label.appendChild(this.#all.count);

		this.#all.label.addEventListener("click", () => {
			if (!this.#favoritesEnabled) {
				return;
			}

			this.switchTab("all");
		});

		this.#all.container = make("div", "tab", "active");

		this.#_options.appendChild(this.#all.container);

		// custom tabs
		for (const tab of this.#tabs) {
			const label = make("div", "tab-title");

			label.textContent = tab
				.split("_")
				.map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
				.join(" ");

			_tabs.appendChild(label);

			const count = make("sup", "count");

			count.textContent = this.#options.filter(opt => opt.tabs.includes(tab)).length;

			label.appendChild(count);

			label.addEventListener("click", () => {
				this.switchTab(tab);
			});

			const container = make("div", "tab");

			this.#_options.appendChild(container);

			this.#tabData[tab] = {
				label: label,
				count: count,
				container: container,
			};
		}

		// favorites tab
		if (this.#favoritesEnabled) {
			this.#favorites.label = make("div", "tab-title");

			this.#favorites.label.textContent = "Favorites";

			_tabs.appendChild(this.#favorites.label);

			this.#favorites.count = make("sup", "count");

			this.#favorites.count.textContent = "0";

			this.#favorites.label.appendChild(this.#favorites.count);

			this.#favorites.label.addEventListener("click", () => {
				this.switchTab("favorites");
			});

			this.#favorites.container = make("div", "tab");

			this.#favorites.container.classList.add("favorites-container");

			this.#_options.appendChild(this.#favorites.container);

			this.#setupFavoritesDragAndDrop();
		}

		// options
		for (const option of this.#options) {
			// option wrapper
			const _opt = make("div", "opt");

			_opt.title = option.title || "";

			_opt.classList.add(...option.classes);

			if (option.disabled) {
				_opt.classList.add("disabled");
			}

			_opt.addEventListener("click", () => {
				if (option.disabled) {
					return;
				}

				if (this.#multiple) {
					this.#toggle(option.value);

					return;
				}

				this.#_select.value = option.value;
				this.#_select.dispatchEvent(new Event("change"));

				this.#_dropdown.classList.remove("open");
			});

			// option label
			const _label = make("div", "label");

			_opt.appendChild(_label);

			const _titleWrap = make("div", "title-wrap");

			_label.appendChild(_titleWrap);

			// icon (optional)
			if (option.icon) {
				const _icon = make("div", "icon");

				_icon.style.setProperty("background-image", `url(${option.icon})`);

				_titleWrap.appendChild(_icon);
			}

			const _span = make("span");

			_span.textContent = option.label;

			_titleWrap.appendChild(_span);

			// new tag
			if (option.new) {
				const _new = make("sup", "new");

				_new.textContent = "new";
				_new.title = "Less than 2 weeks old";

				_span.appendChild(_new);
			}

			// prices
			if (option.prices?.length) {
				const _prices = make("span", "prices");

				for (const price of option.prices) {
					const badge = make("span", "price-badge", price.className);

					badge.textContent = price.label;
					_prices.appendChild(badge);
				}

				_label.appendChild(_prices);
			}

			// add to options (all)
			this.#all.container.appendChild(_opt);

			option.el = _opt;
			option.clones = {};

			if (this.#reorderable && this.#isReorderableOption(option)) {
				this.#bindReorderDrag(_opt, option);
			}

			// add to custom tabs
			for (const tab of option.tabs) {
				const tabMeta = this.#tabData[tab];

				if (!tabMeta) {
					continue;
				}

				const clone = option.el.cloneNode(true);

				tabMeta.container.appendChild(clone);

				clone.addEventListener("click", () => {
					if (option.disabled) {
						return;
					}

					if (this.#multiple) {
						this.#toggle(option.value);

						return;
					}

					this.#_select.value = option.value;
					this.#_select.dispatchEvent(new Event("change"));

					this.#_dropdown.classList.remove("open");
				});

				clone.addEventListener("auxclick", event => {
					if (event.button !== 1 || !this.#favoritesEnabled) {
						return;
					}

					event.preventDefault();

					this.#makeFavorite(option);
				});

				if (this.#favoritesEnabled) {
					this.#preventMiddleClickScroll(clone);
				}

				option.clones[tab] = clone;
			}

			// handle favorite
			if (this.#favoritesEnabled) {
				if (this.#favoriteOrder.includes(option.value)) {
					option.favorite = true;
				}

				_opt.addEventListener("auxclick", event => {
					if (event.button !== 1) {
						return;
					}

					event.preventDefault();
					this.#makeFavorite(option);
				});

				this.#preventMiddleClickScroll(_opt);
			}
		}

		// render favorites in order
		if (this.#favoritesEnabled) {
			for (const favId of this.#favoriteOrder) {
				const option = this.#options.find(opt => opt.value === favId);

				if (option?.favorite) {
					this.#createFavoriteClone(option, true);
				}
			}

			this.#updateFavoritesCount();
		}

		if (this.#reorderable) {
			this.#setupListDragAndDrop(this.#all.container, () => this.#updateReorderOrderFromDOM());
		}

		// live search (if enabled)
		if (this.#search) {
			const searchWrapper = make("div", "search-wrapper");

			this.#_search = make("input", "search");

			this.#_search.type = "text";
			this.#_search.placeholder = "Search...";

			this.#_search.addEventListener("input", () => {
				this.#filter();
			});

			this.#_search.addEventListener("keydown", event => {
				if (event.key !== "Escape") {
					return;
				}

				this.#clearFilters();

				this.#_dropdown.classList.remove("open");
			});

			this.#_search.addEventListener("auxclick", event => {
				if (event.button !== 1) {
					return;
				}

				this.#clearFilters();
			});

			searchWrapper.appendChild(this.#_search);

			_content.appendChild(searchWrapper);
		}

		// add to dom
		this.#_select.after(this.#_dropdown);

		// ensure width does not change on filter
		if (this.#_search) {
			const width = _content.getBoundingClientRect().width;

			if (width > 0) {
				_content.style.width = `${width}px`;
			}
		}

		this.#_dropdown.classList.remove("open");

		this.#render();

		for (const option of this.#options) {
			const els = [option.el];

			for (const tab in option.clones) {
				els.push(option.clones[tab]);
			}

			if (option.favoriteClone) {
				els.push(option.favoriteClone);
			}

			els.forEach(el => {
				el.addEventListener("mouseenter", () => {
					this.#trigger("option:hover", option.value);
				});
			});
		}

		this.#_options.addEventListener("mouseleave", () => {
			this.#trigger("option:hover", false);
		});
	}

	#toggleDropdownOpen() {
		const willOpen = !this.#_dropdown.classList.contains("open");

		if (willOpen) {
			const rect = this.#_dropdown.getBoundingClientRect();

			if (rect.top < 250 && rect.top < window.innerHeight - rect.bottom) {
				this.#_dropdown.classList.add("open-down");
			} else {
				this.#_dropdown.classList.remove("open-down");
			}
		}

		this.#_dropdown.classList.toggle("open");

		let selection = false;

		if (this.#multiple) {
			selection = this.#options.find(option => this.#selectedValues.has(option.value));
		} else {
			selection = this.#options[this.#selected];
		}

		selection?.el?.scrollIntoView({
			behavior: "smooth",
			block: "nearest",
			inline: "nearest",
		});

		this.#_search?.focus();
	}

	#isReorderableOption(option) {
		return !option.disabled && !option.noFavorite;
	}

	#bindReorderDrag(el, option) {
		el.setAttribute("draggable", "true");
		el.classList.add("reorder-item");

		el.addEventListener("dragstart", event => {
			event.dataTransfer.setData("application/paws-dropdown-reorder", option.value);
			event.dataTransfer.setData("text/plain", option.value);
			event.dataTransfer.effectAllowed = "move";

			el.classList.add("dragging");

			this.#dragState.draggedOption = option;
			this.#dragState.container = this.#all.container;
		});

		el.addEventListener("dragend", () => {
			el.classList.remove("dragging");

			this.#dragState.draggedOption = false;

			const indicator = this.#dragState.dropIndicator;

			if (indicator?.parentNode) {
				indicator.remove();
			}
		});
	}

	#setupFavoritesDragAndDrop() {
		this.#setupListDragAndDrop(this.#favorites.container, () => this.#updateFavoriteOrderFromDOM());
	}

	#setupListDragAndDrop(container, onDrop) {
		this.#dragState.container = container;

		// drop indicator
		this.#dragState.dropIndicator = document.createElement("div");

		this.#dragState.dropIndicator.className = "drop-indicator";

		container.addEventListener("dragover", event => {
			if (!this.#dragState.draggedOption) {
				return;
			}

			event.preventDefault();
			event.dataTransfer.dropEffect = "move";

			this.#handleDragOver(event.clientY);
		});

		document.addEventListener("dragover", this.#handleDocumentDragOver);

		container.addEventListener("drop", event => {
			if (!this.#dragState.draggedOption) {
				return;
			}

			event.preventDefault();

			this.#handleDrop(onDrop);
		});

		container.addEventListener("dragleave", event => {
			if (!container.contains(event.relatedTarget)) {
				this.#dragState.dropIndicator.remove();
			}
		});
	}

	#handleDocumentDragOver = event => {
		if (!this.#dragState.draggedOption) {
			return;
		}

		const container = this.#dragState.container,
			rect = container.getBoundingClientRect();

		if (event.clientY < rect.top) {
			event.preventDefault();

			const firstOpt = container.querySelector(".opt");

			if (firstOpt) {
				container.insertBefore(this.#dragState.dropIndicator, firstOpt);
			} else {
				container.appendChild(this.#dragState.dropIndicator);
			}
		} else if (event.clientY > rect.bottom) {
			event.preventDefault();

			container.appendChild(this.#dragState.dropIndicator);
		}
	};

	#handleDragOver(clientY) {
		const container = this.#dragState.container,
			dropIndicator = this.#dragState.dropIndicator,
			afterElement = this.#getDragAfterElement(container, clientY);

		if (afterElement) {
			afterElement.before(dropIndicator);
		} else {
			container.appendChild(dropIndicator);
		}
	}

	#handleDrop(onDrop) {
		const container = this.#dragState.container,
			dropIndicator = this.#dragState.dropIndicator,
			draggable = container.querySelector(".dragging");

		if (draggable && dropIndicator.parentNode) {
			dropIndicator.before(draggable);

			if (this.#reorderable) {
				this.#pinFixedOptions(container);
			}

			onDrop?.();
		}
	}

	#pinFixedOptions(container) {
		const fixed = [...container.querySelectorAll(".opt:not(.reorder-item)")];

		for (let i = fixed.length - 1; i >= 0; i--) {
			container.insertBefore(fixed[i], container.firstChild);
		}
	}

	#updateReorderOrderFromDOM() {
		const newOrder = [];

		this.#all.container.querySelectorAll(".opt").forEach(el => {
			const option = this.#options.find(opt => opt.el === el);

			if (option && this.#isReorderableOption(option)) {
				newOrder.push(option.value);
			}
		});

		this.#syncSelectOrder(newOrder);
		this.#trigger("reorder", newOrder);
	}

	#syncSelectOrder(order) {
		const select = this.#_select,
			fixed = [],
			byValue = new Map();

		for (const option of [...select.options]) {
			if (option.disabled || option.value === "" || "noFavorite" in option.dataset) {
				fixed.push(option);
			} else {
				byValue.set(option.value, option);
			}
		}

		for (const option of fixed) {
			select.appendChild(option);
		}

		for (const value of order) {
			const option = byValue.get(value);

			if (option) {
				select.appendChild(option);
				byValue.delete(value);
			}
		}

		for (const option of byValue.values()) {
			select.appendChild(option);
		}
	}

	#getDragAfterElement(container, y) {
		const selector = this.#reorderable ? ".opt.reorder-item:not(.dragging)" : ".opt:not(.dragging)",
			draggableElements = [...container.querySelectorAll(selector)];

		return draggableElements.reduce(
			(closest, child) => {
				const box = child.getBoundingClientRect(),
					offset = y - box.top - box.height / 2;

				if (offset < 0 && offset > closest.offset) {
					return {
						offset: offset,
						element: child,
					};
				}

				return closest;
			},
			{
				offset: Number.NEGATIVE_INFINITY,
			}
		).element;
	}

	#updateFavoriteOrderFromDOM() {
		const newOrder = [];

		this.#favorites.container.querySelectorAll(".opt").forEach(el => {
			for (const option of this.#options) {
				if (option.favoriteClone === el) {
					newOrder.push(option.value);

					break;
				}
			}
		});

		this.#favoriteOrder = newOrder;

		this.#trigger("favorite", this.#favoriteOrder);
	}

	#updateFavoritesCount() {
		if (this.#favorites.count) {
			this.#favorites.count.textContent = this.#favoriteOrder.length;
		}
	}

	#preventMiddleClickScroll(element) {
		element.addEventListener("mousedown", event => {
			if (event.button === 1) {
				event.preventDefault();
			}
		});
	}

	#createFavoriteClone(option, silent = false) {
		if (option.favoriteClone) {
			option.favoriteClone.remove();
		}

		option.el.classList.add("favorite");

		for (const tab in option.clones) {
			option.clones[tab].classList.add("favorite");
		}

		option.favoriteClone = option.el.cloneNode(true);

		option.favoriteClone.setAttribute("draggable", "true");
		option.favoriteClone.classList.add("favorite-item");

		option.favoriteClone.addEventListener("dragstart", event => {
			event.dataTransfer.setData("text/plain", option.value);

			event.dataTransfer.effectAllowed = "move";

			option.favoriteClone.classList.add("dragging");

			this.#dragState.draggedOption = option;
		});

		option.favoriteClone.addEventListener("dragend", () => {
			option.favoriteClone.classList.remove("dragging");

			this.#dragState.draggedOption = false;

			const indicator = this.#dragState.dropIndicator;

			if (indicator?.parentNode) {
				indicator.remove();
			}
		});

		// click to select
		option.favoriteClone.addEventListener("click", () => {
			if (option.disabled) {
				return;
			}

			if (this.#multiple) {
				this.#toggle(option.value);

				return;
			}

			this.#_select.value = option.value;
			this.#_select.dispatchEvent(new Event("change"));

			this.#_dropdown.classList.remove("open");
		});

		// middle click to remove
		option.favoriteClone.addEventListener("auxclick", event => {
			if (event.button !== 1) {
				return;
			}

			event.preventDefault();

			this.#makeFavorite(option);
		});

		this.#preventMiddleClickScroll(option.favoriteClone);

		// hover listener
		option.favoriteClone.addEventListener("mouseenter", () => {
			this.#trigger("option:hover", option.value);
		});

		// Insert in correct position based on order
		const currentIndex = this.#favoriteOrder.indexOf(option.value),
			nextFavId = this.#favoriteOrder[currentIndex + 1];

		if (nextFavId) {
			const nextOption = this.#options.find(opt => opt.value === nextFavId);

			if (nextOption?.favoriteClone) {
				this.#favorites.container.insertBefore(option.favoriteClone, nextOption.favoriteClone);
			} else {
				this.#favorites.container.appendChild(option.favoriteClone);
			}
		} else {
			this.#favorites.container.appendChild(option.favoriteClone);
		}

		if (!silent) {
			this.#updateFavoritesCount();

			this.#trigger("favorite", this.#favoriteOrder);
		}
	}

	#render() {
		if (this.#multiple) {
			for (const option of this.#options) {
				const active = this.#selectedValues.has(option.value);

				option.el.classList.toggle("active", active);
				option.favoriteClone?.classList?.toggle("active", active);

				for (const tab in option.clones) {
					option.clones[tab].classList.toggle("active", active);
				}
			}

			const selected = this.#options.filter(option => this.#selectedValues.has(option.value));

			this.#_selected.classList.remove("all-tags");

			if (!selected.length) {
				this.#_selected.title = this.#_select.title;
				this.#_selected.textContent = "None";

				this.#_dropdown.removeAttribute("data-value");

				return;
			}

			const labels = selected.map(option => option.label),
				title = labels.join(", ");

			this.#_selected.title = title;
			this.#_selected.textContent = labels.length <= 2 ? title : `${labels.length} selected`;

			this.#_dropdown.setAttribute("data-value", selected.map(option => option.value).join(","));

			return;
		}

		if (this.#selected === false) {
			for (const key in this.#options) {
				const option = this.#options[key];

				option.el.classList.remove("active");
				option.favoriteClone?.classList?.remove("active");

				for (const tab in option.clones) {
					option.clones[tab].classList.remove("active");
				}
			}

			const placeholder = this.#_select.querySelector("option[disabled]");
			this.#_selected.title = placeholder ? placeholder.textContent : "";
			this.#_selected.textContent = placeholder ? placeholder.textContent : "";

			this.#_dropdown.removeAttribute("data-value");

			return;
		}

		for (const key in this.#options) {
			const option = this.#options[key];

			option.el.classList.remove("active");
			option.favoriteClone?.classList?.remove("active");

			for (const tab in option.clones) {
				option.clones[tab].classList.remove("active");
			}
		}

		const selection = this.#options[this.#selected];

		selection.el.classList.add("active");
		selection.favoriteClone?.classList?.add("active");

		for (const tab in selection.clones) {
			selection.clones[tab].classList.add("active");
		}

		this.#_selected.title = selection.title || this.#_select.title;
		this.#_selected.innerHTML = selection.el.innerHTML;

		this.#_dropdown.setAttribute("data-value", selection.value);
	}

	#trigger(event, data) {
		this.#_select.dispatchEvent(
			new CustomEvent(event, {
				detail: data,
				bubbles: true,
			})
		);

		if (this.#events[event]) {
			for (const cb of this.#events[event]) {
				cb(data);
			}
		}
	}

	switchTab(tab = "all") {
		if (this.#activeTab) {
			const current = this.#_options;

			this.#tabScroll[this.#activeTab] = current.scrollTop;
		}

		const isAll = tab === "all",
			isFav = tab === "favorites";

		this.#all.label.classList.toggle("active", isAll);
		this.#all.container.classList.toggle("active", isAll);

		if (this.#favorites.label) {
			this.#favorites.label.classList.toggle("active", isFav);
			this.#favorites.container.classList.toggle("active", isFav);
		}

		for (const tabName in this.#tabData) {
			const tabMeta = this.#tabData[tabName],
				active = tab === tabName;

			tabMeta.label.classList.toggle("active", active);
			tabMeta.container.classList.toggle("active", active);
		}

		this.#activeTab = tab;

		const saved = this.#tabScroll[this.#activeTab];

		if (typeof saved === "number") {
			this.#_options.scrollTop = saved;
		} else {
			const selection = this.#options[this.#selected];

			let el = null;

			if (selection) {
				if (tab === "all") {
					el = selection.el;
				} else if (tab === "favorites") {
					el = selection.favoriteClone;
				} else {
					el = selection.clones?.[tab];
				}
			}

			if (el) {
				el.scrollIntoView({
					behavior: "instant",
					block: "nearest",
					inline: "nearest",
				});
			} else {
				this.#_options.scrollTop = 0;
			}
		}

		this.#_search?.focus();

		this.#trigger("tab", tab);
	}

	#makeFavorite(option) {
		if (option.noFavorite || option.disabled) {
			return;
		}

		option.favorite = !option.favorite;

		if (!option.favorite) {
			const idx = this.#favoriteOrder.indexOf(option.value);

			if (idx > -1) {
				this.#favoriteOrder.splice(idx, 1);
			}

			option.el.classList.remove("favorite");

			for (const tab in option.clones) {
				option.clones[tab].classList.remove("favorite");
			}

			if (option.favoriteClone) {
				option.favoriteClone.remove();

				option.favoriteClone = null;
			}

			this.#updateFavoritesCount();

			this.#trigger("favorite", this.#favoriteOrder);

			return;
		}

		if (!this.#favoriteOrder.includes(option.value)) {
			this.#favoriteOrder.unshift(option.value);
		}

		this.#createFavoriteClone(option, true);

		this.#updateFavoritesCount();

		this.#trigger("favorite", this.#favoriteOrder);
	}

	setFavorites(order) {
		this.#favoriteOrder = Array.isArray(order) ? [...order] : [];

		this.#favorites.container.innerHTML = "";

		for (const option of this.#options) {
			option.favorite = false;

			option.el.classList.remove("favorite");

			option.favoriteClone = null;

			for (const tab in option.clones) {
				option.clones[tab].classList.remove("favorite");
			}
		}

		for (const value of this.#favoriteOrder) {
			const option = this.#options.find(opt => opt.value === value);

			if (option) {
				option.favorite = true;

				this.#createFavoriteClone(option, true);
			}
		}

		this.#updateFavoritesCount();
	}

	destroy() {
		document.removeEventListener("dragover", this.#handleDocumentDragOver);

		if (this.#_select?.__pawsDropdown === this) {
			delete this.#_select.__pawsDropdown;
		}

		this.#_dropdown?.remove();
	}

	#clearFilters() {
		if (!this.#_search) {
			return;
		}

		this.#_search.value = "";

		this.#filter();
	}

	#filter() {
		if (!this.#_search) {
			return;
		}

		const query = searchable(this.#_search.value);

		for (const option of this.#options) {
			const matchesSearch = !query || option.search.includes(query);

			if (matchesSearch) {
				option.el.classList.remove("filtered");
				option.favoriteClone?.classList?.remove("filtered");

				for (const tab in option.clones) {
					option.clones[tab].classList.remove("filtered");
				}
			} else {
				option.el.classList.add("filtered");
				option.favoriteClone?.classList?.add("filtered");

				for (const tab in option.clones) {
					option.clones[tab].classList.add("filtered");
				}
			}
		}
	}

	#syncMultiple(triggerChange = true) {
		for (const option of this.#_select.options) {
			option.selected = this.#selectedValues.has(option.value);
		}

		if (triggerChange) {
			this.#_select.dispatchEvent(new Event("change"));
		}

		this.#render();
	}

	#toggle(value) {
		if (this.#selectedValues.has(value)) {
			this.#selectedValues.delete(value);
		} else {
			this.#selectedValues.add(value);
		}

		this.#syncMultiple(true);
	}

	#set(value) {
		if (this.#multiple) {
			this.#selectedValues = new Set([value]);

			this.#syncMultiple(false);

			return;
		}

		const index = this.#options.findIndex(option => option.value === value);

		if (this.#selected === index) {
			return;
		}

		this.#selected = index === -1 ? false : index;

		this.#render();
	}

	setAvailable(available) {
		for (const option of this.#options) {
			if (!available || available.includes(option.value)) {
				option.el.classList.remove("unavailable");
				option.favoriteClone?.classList?.remove("unavailable");

				for (const tab in option.clones) {
					option.clones[tab].classList.remove("unavailable");
				}
			} else {
				option.el.classList.add("unavailable");
				option.favoriteClone?.classList?.add("unavailable");

				for (const tab in option.clones) {
					option.clones[tab].classList.add("unavailable");
				}
			}
		}

		if (available && !available.includes(this.#_select.value)) {
			const currentIndex = this.#options.findIndex(option => option.value === this.#_select.value),
				availableIndexes = this.#options
					.map((option, index) => ({
						index: index,
						value: option.value,
					}))
					.filter(option => available.includes(option.value));

			if (availableIndexes.length) {
				const fallback = availableIndexes.reduce((closest, option) => {
					if (!closest) {
						return option;
					}

					const closestDistance = Math.abs(closest.index - currentIndex),
						distance = Math.abs(option.index - currentIndex);

					if (distance < closestDistance) {
						return option;
					}

					if (distance === closestDistance && option.index < closest.index) {
						return option;
					}

					return closest;
				}, false);

				this.#_select.value = fallback.value;
			}
		}

		this.#render();
	}

	on(event, cb) {
		if (!this.#events[event]) {
			this.#events[event] = [];
		}

		this.#events[event].push(cb);
	}

	setValues(values, triggerChange = true) {
		if (!this.#multiple) {
			if (!values?.length) {
				return;
			}

			this.#_select.value = values[0];

			return;
		}

		const allowed = new Set(this.#options.map(option => option.value));

		this.#selectedValues = new Set((values || []).filter(value => allowed.has(value)));

		this.#syncMultiple(triggerChange);
	}

	getValues() {
		if (!this.#multiple) {
			return this.#selected === false ? [] : [this.#options[this.#selected].value];
		}

		return Array.from(this.#selectedValues);
	}
}

function searchable(text) {
	// lowercase
	text = text.toLowerCase();

	// only alpha-num
	text = text.replace(/[^\w]/g, "");

	return text.trim();
}

document.body.addEventListener("click", event => {
	const clicked = event.target.closest(".dropdown");

	document.querySelectorAll(".dropdown").forEach(element => {
		if (element === clicked) {
			return;
		}

		element.classList.remove("open");
	});
});

export function dropdown(el, favorites = false, tabs = []) {
	return new Dropdown(el, favorites, tabs);
}
