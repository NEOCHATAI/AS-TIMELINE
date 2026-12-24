// Reads frames of one video in the order a clip plays them. Going forwards it
// stays one frame ahead of playback. Going backwards it decodes a short stretch
// at a time and hands it out from the end, because video only decodes forwards.

import { CanvasSink, type InputVideoTrack, type WrappedCanvas } from "mediabunny";

export interface FrameRequest {
	/** Seconds into the file. */
	time: number;
	/** Also wait for the frame after it, for in-between pictures. */
	wantsNext?: boolean;
}

export interface FrameReading {
	frame: WrappedCanvas;
	next: WrappedCanvas | null;
}

export interface FrameReader {
	/** Frames that would follow without a jump. */
	follows(time: number): boolean;
	read(request: FrameRequest): Promise<FrameReading | null>;
	/** Stops the decoder. Reading again starts it back up. */
	release(): void;
}

/** Some files round frame times to the millisecond. */
const SLACK = 0.001;
/** Further ahead than this, jumping beats decoding everything in between. */
const READ_THROUGH_SECONDS = 2;
const BACKWARDS_BYTES = 230e6;

const starts = (frame: WrappedCanvas, time: number) => frame.timestamp <= time + SLACK;

abstract class QueuedReader implements FrameReader {
	private queue: Promise<unknown> = Promise.resolve();
	private latest = 0;
	protected isReleased = false;

	abstract follows(time: number): boolean;
	protected abstract resolve(request: FrameRequest): Promise<FrameReading | null>;
	protected abstract current(): FrameReading | null;
	protected abstract stop(): Promise<void>;

	read(request: FrameRequest): Promise<FrameReading | null> {
		const turn = ++this.latest;
		this.isReleased = false;
		// While scrubbing, requests that were overtaken don't get their own seek.
		const reading = this.queue.then(() => {
			const known = turn === this.latest ? null : this.current();
			return known ?? this.resolve(request);
		});
		this.queue = reading.catch(() => {});
		return reading;
	}

	release(): void {
		this.isReleased = true;
		this.queue = this.queue.then(() => (this.isReleased ? this.stop() : undefined)).catch(() => {});
	}
}

export class ForwardReader extends QueuedReader {
	private readonly sink: CanvasSink;
	private iterator: AsyncGenerator<WrappedCanvas, void, unknown> | null = null;
	private frame: WrappedCanvas | null = null;
	private next: WrappedCanvas | null = null;
	private hasEnded = false;
	private pending: Promise<void> | null = null;

	constructor(track: InputVideoTrack) {
		super();
		// The one shown, the one after it, and one being decoded.
		this.sink = new CanvasSink(track, { poolSize: 4, fit: "contain" });
	}

	follows(time: number): boolean {
		return this.frame !== null && starts(this.frame, time) && time < this.frame.timestamp + READ_THROUGH_SECONDS;
	}

	protected current(): FrameReading | null {
		return this.frame && { frame: this.frame, next: this.next };
	}

	protected async resolve({ time, wantsNext }: FrameRequest): Promise<FrameReading | null> {
		const isOnTrack = this.iterator !== null && (this.follows(time) || (this.hasEnded && this.frame !== null && starts(this.frame, time)));
		if (!isOnTrack) await this.seek(time);
		await this.advanceTo(time);
		this.readAhead();
		if (wantsNext) await this.pending;
		return this.current();
	}

	protected async stop(): Promise<void> {
		await this.pending;
		await this.iterator?.return();
		this.iterator = null;
		this.next = null;
		this.hasEnded = false;
	}

	private async seek(time: number): Promise<void> {
		await this.stop();
		this.iterator = this.sink.canvases(Math.max(0, time + SLACK));
		this.frame = (await this.pull()) ?? this.frame;
	}

	private async advanceTo(time: number): Promise<void> {
		while (!this.hasEnded) {
			await this.pending;
			this.next ??= await this.pull();
			if (!this.next || !starts(this.next, time)) return;
			this.frame = this.next;
			this.next = null;
			// Usually this is the frame wanted, so don't wait for the one after it.
			// The end is a sum, so it can come out a hair after the next frame's start.
			if (time + SLACK < this.frame.timestamp + this.frame.duration) return;
		}
	}

	private readAhead(): void {
		if (this.pending || this.next || this.hasEnded || !this.iterator) return;
		this.pending = this.pull().then((frame) => {
			this.next = frame;
			this.pending = null;
		});
	}

	private async pull(): Promise<WrappedCanvas | null> {
		if (!this.iterator) return null;
		try {
			const { value, done } = await this.iterator.next();
			if (!done && value) return value;
			this.hasEnded = true;
		} catch (error) {
			console.warn("Stopped reading video, will start again:", error);
			this.iterator = null;
		}
		return null;
	}
}

interface Stretch {
	/** The frames cover `from` up to `to`, in seconds. */
	from: number;
	to: number;
	frames: WrappedCanvas[];
}

export class BackwardReader extends QueuedReader {
	private readonly sink: CanvasSink;
	private readonly seconds: number;
	/** What each reused canvas holds, to notice when an old frame was painted over. */
	private readonly painted = new WeakMap<object, number>();
	private stretch: Stretch | null = null;
	private older: Promise<Stretch | null> | null = null;
	private olderFrom = Number.NaN;
	/** The frame right after the current stretch. */
	private after: WrappedCanvas | null = null;
	private shown: FrameReading | null = null;

	constructor(track: InputVideoTrack, { frameRate, size }: { frameRate: number; size: { width: number; height: number } }) {
		super();
		const each = size.width * size.height * 4;
		const count = Math.min(24, Math.max(5, Math.floor(BACKWARDS_BYTES / each / 2) - 2));
		this.seconds = (count * 0.9) / frameRate;
		this.sink = new CanvasSink(track, { poolSize: count * 2 + 4, fit: "contain", ...size });
	}

	follows(time: number): boolean {
		return this.stretch !== null && time < this.stretch.to && time >= this.stretch.from - this.seconds;
	}

	protected current(): FrameReading | null {
		return this.shown;
	}

	protected async stop(): Promise<void> {
		await this.older;
		this.older = null;
		this.stretch = null;
		this.after = null;
	}

	protected async resolve({ time }: FrameRequest): Promise<FrameReading | null> {
		const at = Math.max(0, time);
		if (this.stretch && at < this.stretch.from && at >= this.olderFrom) {
			const older = await this.older;
			this.after = this.stretch.frames[0] ?? null;
			this.stretch = older;
			this.older = null;
		}
		let index = this.find(at);
		if (index < 0) {
			await this.stop();
			this.stretch = await this.load({ from: Math.max(0, at - this.seconds), to: at + SLACK * 2 });
			index = this.find(at);
		}
		const { stretch } = this;
		if (!stretch || index < 0) return null;
		if (!this.older && stretch.from > 0 && index <= stretch.frames.length / 2) {
			this.olderFrom = Math.max(0, stretch.from - this.seconds);
			this.older = this.load({ from: this.olderFrom, to: stretch.from });
		}
		this.shown = { frame: stretch.frames[index], next: stretch.frames[index + 1] ?? this.after };
		return this.shown;
	}

	private find(time: number): number {
		const { stretch } = this;
		if (!stretch || time < stretch.from || time >= stretch.to) return -1;
		let index = stretch.frames.length - 1;
		while (index > 0 && !starts(stretch.frames[index], time)) index--;
		const frame = stretch.frames[index];
		return frame && this.painted.get(frame.canvas) === frame.timestamp ? index : -1;
	}

	private async load({ from, to }: { from: number; to: number }): Promise<Stretch | null> {
		const frames: WrappedCanvas[] = [];
		try {
			for await (const frame of this.sink.canvases(from, to)) {
				this.painted.set(frame.canvas, frame.timestamp);
				frames.push(frame);
			}
		} catch (error) {
			console.warn("Couldn't read this part of the video:", error);
		}
		return frames.length > 0 ? { from, to, frames } : null;
	}
}
