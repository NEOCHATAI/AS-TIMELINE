// Writes an animated GIF frame by frame, from the GIF89a specification
// (CompuServe, 1990). Each frame has colours of its own and only holds the
// pixels that changed, which keeps still parts steady and files small.

import { compress } from "./lzw";
import { buildPalette, mapToPalette } from "./palette";

/** One of the 256 numbers means "leave what is there". */
const MAX_COLORS = 255;
/** Differences this small are noise from the video, not a change. */
const NOISE = 3;
const MAX_DELAY = 65535;

interface Frame {
	at: number;
	/** Everything after the frame's delay. */
	head: Uint8Array<ArrayBuffer>;
	data: Uint8Array<ArrayBuffer>;
	transparent: number;
}

export interface GifSize {
	width: number;
	height: number;
}

export class GifWriter {
	private readonly size: GifSize;
	/** The pixels as they were when last written. */
	private shown: Uint8ClampedArray | null = null;
	/** Held back until the next frame says how long it stays. */
	private waiting: Frame | null = null;

	constructor(size: GifSize) {
		this.size = size;
	}

	/** Adds a picture that appears at `at`, in hundredths of a second. Returns the bytes that are ready. */
	add({ pixels, at }: { pixels: Uint8ClampedArray; at: number }): Uint8Array<ArrayBuffer> {
		const { width, height } = this.size;
		if (pixels.length !== width * height * 4) throw new Error("The picture doesn't have the size of the GIF.");
		const isFirst = this.shown === null;
		const changes = this.shown ? findChanges({ pixels, shown: this.shown, width }) : null;
		if (changes && changes.area === null) return new Uint8Array();

		const ready = this.waiting ? joinFrame({ frame: this.waiting, until: at }) : new Uint8Array();
		const area = changes?.area ?? { left: 0, top: 0, width, height };
		const part = crop({ pixels, isChanged: changes?.isChanged, area, width });
		this.waiting = buildFrame({ ...part, area, at });
		if (this.shown && changes) keepChanges({ shown: this.shown, pixels, isChanged: changes.isChanged });
		else this.shown = pixels.slice();
		return isFirst ? join([header(this.size), ready]) : ready;
	}

	/** The last bytes. `until` is when the animation starts again. */
	finish({ until }: { until: number }): Uint8Array<ArrayBuffer> {
		if (!this.waiting) throw new Error("A GIF needs at least one picture.");
		const last = joinFrame({ frame: this.waiting, until });
		this.waiting = null;
		return join([last, Uint8Array.of(0x3b)]);
	}
}

const low = (value: number) => value & 255;
const high = (value: number) => (value >> 8) & 255;

function header({ width, height }: GifSize): Uint8Array<ArrayBuffer> {
	const text = (value: string) => [...value].map((character) => character.charCodeAt(0));
	return Uint8Array.from([
		...text("GIF89a"),
		low(width), high(width), low(height), high(height),
		// No colours for the whole file, no background, square pixels.
		0x70, 0, 0,
		// Repeats for ever.
		0x21, 0xff, 11, ...text("NETSCAPE2.0"), 3, 1, 0, 0, 0,
	]);
}

interface Area extends GifSize {
	left: number;
	top: number;
}

function findChanges({ pixels, shown, width }: { pixels: Uint8ClampedArray; shown: Uint8ClampedArray; width: number }): {
	isChanged: Uint8Array;
	area: Area | null;
} {
	const isChanged = new Uint8Array(pixels.length / 4);
	let left = width;
	let right = -1;
	let top = -1;
	let bottom = -1;
	for (let pixel = 0, at = 0; at < pixels.length; pixel++, at += 4) {
		if (
			Math.abs(pixels[at] - shown[at]) <= NOISE &&
			Math.abs(pixels[at + 1] - shown[at + 1]) <= NOISE &&
			Math.abs(pixels[at + 2] - shown[at + 2]) <= NOISE
		) {
			continue;
		}
		isChanged[pixel] = 1;
		const x = pixel % width;
		const y = (pixel - x) / width;
		if (x < left) left = x;
		if (x > right) right = x;
		if (top < 0) top = y;
		bottom = y;
	}
	return { isChanged, area: top < 0 ? null : { left, top, width: right - left + 1, height: bottom - top + 1 } };
}

function keepChanges({ shown, pixels, isChanged }: { shown: Uint8ClampedArray; pixels: Uint8ClampedArray; isChanged: Uint8Array }): void {
	for (let pixel = 0; pixel < isChanged.length; pixel++) {
		if (!isChanged[pixel]) continue;
		for (let at = pixel * 4; at < pixel * 4 + 3; at++) shown[at] = pixels[at];
	}
}

function crop({ pixels, isChanged, area, width }: { pixels: Uint8ClampedArray; isChanged?: Uint8Array; area: Area; width: number }): {
	pixels: Uint8ClampedArray;
	isUsed?: Uint8Array;
} {
	if (!isChanged) return { pixels };
	const part = new Uint8ClampedArray(area.width * area.height * 4);
	const isUsed = new Uint8Array(area.width * area.height);
	for (let row = 0; row < area.height; row++) {
		const from = (area.top + row) * width + area.left;
		part.set(pixels.subarray(from * 4, (from + area.width) * 4), row * area.width * 4);
		isUsed.set(isChanged.subarray(from, from + area.width), row * area.width);
	}
	return { pixels: part, isUsed };
}

function buildFrame({ pixels, isUsed, area, at }: { pixels: Uint8ClampedArray; isUsed?: Uint8Array; area: Area; at: number }): Frame {
	const palette = buildPalette({ pixels, isUsed, size: MAX_COLORS });
	const transparent = palette.colors.length / 3;
	const indices = mapToPalette({ pixels, width: area.width, palette, isUsed, unused: transparent });
	const bits = Math.max(1, Math.ceil(Math.log2(transparent + 1)));
	const colors = new Uint8Array(3 << bits);
	colors.set(palette.colors);
	const { left, top, width, height } = area;
	const place = [0x2c, low(left), high(left), low(top), high(top), low(width), high(width), low(height), high(height), 0x80 | (bits - 1)];
	return {
		at,
		transparent,
		head: join([Uint8Array.from(place), colors]),
		data: compress({ indices, codeSize: Math.max(2, bits) }),
	};
}

function joinFrame({ frame: { at, head, data, transparent }, until }: { frame: Frame; until: number }): Uint8Array<ArrayBuffer> {
	const delay = Math.max(1, Math.min(MAX_DELAY, Math.round(until - at)));
	// The picture stays when the next one comes, and one colour number is see-through.
	const control = Uint8Array.of(0x21, 0xf9, 4, (1 << 2) | 1, low(delay), high(delay), transparent, 0);
	return join([control, head, data]);
}

function join(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
	const all = new Uint8Array(parts.reduce((total, { length }) => total + length, 0));
	let at = 0;
	for (const part of parts) {
		all.set(part, at);
		at += part.length;
	}
	return all;
}
