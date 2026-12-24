// Everything between a decoded file and the speakers reads stereo samples from
// one of these, so noise reduction and time stretching can be stacked.

export interface StereoBlock {
	left: Float32Array;
	right: Float32Array;
}

export interface SampleSource {
	readonly sampleRate: number;
	/** Copies `length` frames from `start` into `target`; silence outside the recording. */
	read(request: { start: number; length: number; target: StereoBlock }): Promise<void>;
	dispose(): void;
}

const INITIAL_CAPACITY = 1 << 15;

/**
 * Base for sources that produce their samples in order. Keeps the last second
 * or so, so readers can step back a little without starting over.
 */
export abstract class SequentialSource implements SampleSource {
	abstract readonly sampleRate: number;
	private left = new Float32Array(INITIAL_CAPACITY);
	private right = new Float32Array(INITIAL_CAPACITY);
	private base = 0;
	private length = 0;
	private hasStarted = false;

	/** Moves to just before `start` and returns the first frame that will follow. */
	protected abstract begin(start: number): Promise<number>;
	/** Appends the next samples. */
	protected abstract advance(): Promise<void>;
	abstract dispose(): void;

	protected get nextFrame(): number {
		return this.base + this.length;
	}

	async read({
		start,
		length,
		target,
	}: {
		start: number;
		length: number;
		target: StereoBlock;
	}): Promise<void> {
		const from = Math.max(0, start);
		const end = start + length;
		if (start < 0) {
			target.left.fill(0, 0, Math.min(length, -start));
			target.right.fill(0, 0, Math.min(length, -start));
		}
		if (end <= from) return;
		const isFarAhead = from > this.nextFrame + this.sampleRate * 2;
		if (!this.hasStarted || from < this.base || isFarAhead) {
			this.length = 0;
			this.base = Math.max(0, await this.begin(from));
			this.hasStarted = true;
		}
		while (this.nextFrame < end) {
			this.trimBefore(from);
			await this.advance();
		}
		const offset = from - this.base;
		target.left.set(this.left.subarray(offset, offset + end - from), from - start);
		target.right.set(this.right.subarray(offset, offset + end - from), from - start);
	}

	protected append(left: Float32Array, right: Float32Array): void {
		const needed = this.length + left.length;
		if (needed > this.left.length) {
			const capacity = Math.max(needed, this.left.length * 2);
			const nextLeft = new Float32Array(capacity);
			const nextRight = new Float32Array(capacity);
			nextLeft.set(this.left.subarray(0, this.length));
			nextRight.set(this.right.subarray(0, this.length));
			this.left = nextLeft;
			this.right = nextRight;
		}
		this.left.set(left, this.length);
		this.right.set(right, this.length);
		this.length = needed;
	}

	private trimBefore(frame: number): void {
		const drop = frame - this.sampleRate - this.base;
		if (drop < this.sampleRate) return;
		const dropped = Math.min(drop, this.length);
		this.left.copyWithin(0, dropped, this.length);
		this.right.copyWithin(0, dropped, this.length);
		this.length -= dropped;
		this.base += dropped;
	}
}

/** Samples already in memory. Used by tests and as the fallback for odd formats. */
export class BufferSource implements SampleSource {
	constructor(
		readonly sampleRate: number,
		private readonly left: Float32Array,
		private readonly right: Float32Array = left,
	) {}

	async read({
		start,
		length,
		target,
	}: {
		start: number;
		length: number;
		target: StereoBlock;
	}): Promise<void> {
		target.left.fill(0, 0, length);
		target.right.fill(0, 0, length);
		const from = Math.max(0, start);
		const to = Math.min(this.left.length, start + length);
		if (to <= from) return;
		target.left.set(this.left.subarray(from, to), from - start);
		target.right.set(this.right.subarray(from, to), from - start);
	}

	dispose(): void {}
}
