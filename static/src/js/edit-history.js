export class EditHistory {
	constructor(initial, limit = 20) {
		this.entries = [JSON.stringify(initial)];
		this.index = 0;
		this.limit = limit;
	}

	get canUndo() {
		return this.index > 0;
	}

	get canRedo() {
		return this.index < this.entries.length - 1;
	}

	push(state) {
		const entry = JSON.stringify(state);

		if (entry === this.entries[this.index]) {
			return;
		}

		this.entries.length = this.index + 1;
		this.entries.push(entry);

		if (this.entries.length > this.limit + 1) {
			this.entries.shift();
		}

		this.index = this.entries.length - 1;
	}

	move(direction) {
		this.index = Math.max(0, Math.min(this.entries.length - 1, this.index + direction));

		return JSON.parse(this.entries[this.index]);
	}
}
