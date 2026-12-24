// Picks the colours of a clip that say something about its light: from several
// frames, without black bars, fades to black or white, and in a number small
// enough to work with.

import { luma, type Rgb } from "./color-math";
import type { ColorMap } from "./grade-math";

/** A small picture: RGBA, 0 to 255. */
export interface ColorFrame {
	width: number;
	height: number;
	rgba: ArrayLike<number>;
}

/** Colours, three numbers each, 0 to 1. */
export type Colors = Float32Array;

/** Darker than this can be a bar. Video black is often not quite zero. */
const BAR = 20 / 255;
/** A bar takes at most this part of the picture, or it's a dark picture. */
const MOST_BAR = 0.4;
const DEFAULT_COUNT = 6000;

export interface Area {
	left: number;
	top: number;
	/** Not included. */
	right: number;
	bottom: number;
}

const brightnessAt = ({ rgba }: ColorFrame, at: number) => luma(rgba[at], rgba[at + 1], rgba[at + 2]) / 255;

/** A frame of one shade says nothing: black between scenes, a flash. */
function isBlank(frame: ColorFrame): boolean {
	const values: number[] = [];
	for (let at = 0; at < frame.rgba.length; at += 4 * 7) values.push(brightnessAt(frame, at));
	values.sort((a, b) => a - b);
	const [low, high] = [values[Math.floor(values.length * 0.02)], values[Math.floor(values.length * 0.98)]];
	return high < 0.06 || low > 0.97;
}

/**
 * The picture without black bars. Bars are there in every frame and on both sides, so what is dark in only
 * some frames or on one side stays.
 */
export function pictureArea(frames: readonly ColorFrame[]): Area {
	const { width, height } = frames[0];
	const isDark = (x: number, y: number) => frames.every((frame) => brightnessAt(frame, (y * width + x) * 4) < BAR);
	const rowIsBar = (y: number) => {
		let bright = 0;
		for (let x = 0; x < width; x++) if (!isDark(x, y)) bright++;
		// Subtitles and noise may touch a bar.
		return bright <= width * 0.02;
	};
	const run = (isBar: (index: number) => boolean, size: number, from: number, step: 1 | -1) => {
		let count = 0;
		while (count < size * MOST_BAR && isBar(from + count * step)) count++;
		return count >= size * MOST_BAR ? 0 : count;
	};
	const bars = (isBar: (index: number) => boolean, size: number) => Math.min(run(isBar, size, 0, 1), run(isBar, size, size - 1, -1));
	const flat = bars(rowIsBar, height);
	const columnIsBar = (x: number) => {
		let bright = 0;
		for (let y = flat; y < height - flat; y++) if (!isDark(x, y)) bright++;
		return bright <= (height - flat * 2) * 0.02;
	};
	const upright = bars(columnIsBar, width);
	// The row next to a bar is a mix of both.
	const inside = (bar: number) => (bar > 0 ? bar + 1 : 0);
	return { left: inside(upright), top: inside(flat), right: width - inside(upright), bottom: height - inside(flat) };
}

/** Evenly spread colours of the frames, passed through `map` if there is one. */
export function collectColors({ frames, count = DEFAULT_COUNT, map }: { frames: readonly ColorFrame[]; count?: number; map?: ColorMap | null }): Colors {
	const useful = frames.filter((frame) => !isBlank(frame));
	if (useful.length === 0) throw new Error("This clip is all black or all white, so there's nothing to go by.");
	// Frames of different sizes come from different files, each with its own bars.
	const groups = Map.groupBy(useful, ({ width, height }) => `${width}x${height}`);
	const spots: Array<{ frame: ColorFrame; at: number }> = [];
	for (const group of groups.values()) {
		const { left, top, right, bottom } = pictureArea(group);
		const total = (right - left) * (bottom - top) * group.length;
		const wanted = (count * group.length) / useful.length;
		// A step that shares no factor with the width doesn't line up into columns.
		const step = Math.max(1, total / wanted);
		const across = right - left;
		for (let i = 0; i < total; i += step) {
			const index = Math.floor(i);
			const frame = group[Math.floor(index / (across * (bottom - top)))];
			const inFrame = index % (across * (bottom - top));
			spots.push({ frame, at: ((top + Math.floor(inFrame / across)) * frame.width + left + (inFrame % across)) * 4 });
		}
	}
	const colors = new Float32Array(spots.length * 3);
	const color: Rgb = [0, 0, 0];
	for (const [i, { frame, at }] of spots.entries()) {
		for (let c = 0; c < 3; c++) color[c] = frame.rgba[at + c] / 255;
		map?.(color);
		colors.set(color, i * 3);
	}
	return colors;
}

/** Every colour through a map, as a new list. */
export function mapColors({ colors, maps }: { colors: Colors; maps: ReadonlyArray<ColorMap | null | undefined> }): Colors {
	const out = new Float32Array(colors.length);
	const color: Rgb = [0, 0, 0];
	for (let i = 0; i < colors.length; i += 3) {
		color[0] = colors[i];
		color[1] = colors[i + 1];
		color[2] = colors[i + 2];
		for (const map of maps) map?.(color);
		out.set(color, i);
	}
	return out;
}

/** The brightness of every colour, clipped the way the screen does, in order. */
export function sortedBrightness(colors: Colors): Float32Array {
	const values = new Float32Array(colors.length / 3);
	const cut = (value: number) => Math.min(1, value);
	for (let i = 0; i < values.length; i++) values[i] = luma(cut(colors[i * 3]), cut(colors[i * 3 + 1]), cut(colors[i * 3 + 2]));
	return values.sort();
}

/** The value a share of the sorted list lies below. */
export function percentile(sorted: ArrayLike<number>, share: number): number {
	const at = Math.min(sorted.length - 1, Math.max(0, share * (sorted.length - 1)));
	const low = Math.floor(at);
	const high = Math.min(sorted.length - 1, low + 1);
	return sorted[low] + (sorted[high] - sorted[low]) * (at - low);
}
