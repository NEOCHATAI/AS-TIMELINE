// Made-up pictures with known colours, for tests.

import { fromLinear, type Rgb, toLinear } from "../color-math";
import type { ColorMap } from "../grade-math";
import type { ColorFrame } from "../samples";

export const hex = (code: string): Rgb => [1, 3, 5].map((at) => Number.parseInt(code.slice(at, at + 2), 16) / 255) as Rgb;

/** The same noise every time. */
export function makeNoise(seed = 1): () => number {
	let state = seed;
	return () => {
		state = (state * 1103515245 + 12345) & 0x7fffffff;
		return state / 0x7fffffff - 0.5;
	};
}

interface Patch {
	color: string;
	/** Share of the picture. */
	share: number;
	/** How much the light falls off across it, in stops. */
	falloff?: number;
}

/** Side by side patches, each shaded from light to dark, with a little noise. */
export function drawPatches({ patches, width = 160, height = 90, seed = 1 }: { patches: Patch[]; width?: number; height?: number; seed?: number }): ColorFrame {
	const rgba = new Float32Array(width * height * 4);
	const noise = makeNoise(seed);
	const total = patches.reduce((sum, { share }) => sum + share, 0);
	for (let x = 0; x < width; x++) {
		let at = ((x + 0.5) / width) * total;
		const { color, falloff = 1.2 } = patches.find(({ share }) => (at -= share) <= 0) ?? patches[patches.length - 1];
		const linear = hex(color).map(toLinear);
		for (let y = 0; y < height; y++) {
			const light = 2 ** (-falloff * (y / height));
			for (let c = 0; c < 3; c++) rgba[(y * width + x) * 4 + c] = 255 * Math.min(1, Math.max(0, fromLinear(linear[c] * light) + noise() * 0.012));
			rgba[(y * width + x) * 4 + 3] = 255;
		}
	}
	return { width, height, rgba };
}

/** The picture filmed under other light, or graded. Rounded to whole steps like a real file. */
export function changed(frame: ColorFrame, ...maps: ColorMap[]): ColorFrame {
	const rgba = new Uint8ClampedArray(frame.rgba.length);
	for (let at = 0; at < rgba.length; at += 4) {
		const color: Rgb = [frame.rgba[at] / 255, frame.rgba[at + 1] / 255, frame.rgba[at + 2] / 255];
		for (const map of maps) map(color);
		for (let c = 0; c < 3; c++) rgba[at + c] = Math.round(Math.min(1, color[c]) * 255);
		rgba[at + 3] = 255;
	}
	return { ...frame, rgba };
}

/** Light of another colour or strength: each channel times a number, in linear light. */
export const underLight = ([r, g, b]: Rgb): ColorMap => (color) => {
	color[0] = fromLinear(toLinear(color[0]) * r);
	color[1] = fromLinear(toLinear(color[1]) * g);
	color[2] = fromLinear(toLinear(color[2]) * b);
};

/** A room with people: walls, clothes, a plant, two faces, something dark and something white. */
const ROOM_PATCHES: Patch[] = [
	{ color: "#e8e8e6", share: 12 },
	{ color: "#9a9a98", share: 14 },
	{ color: "#4a4a4c", share: 10 },
	{ color: "#c29682", share: 8 },
	{ color: "#825c43", share: 7 },
	{ color: "#3f5f8c", share: 12 },
	{ color: "#576c43", share: 9 },
	{ color: "#8b3a36", share: 6 },
	{ color: "#c9b48a", share: 8 },
	{ color: "#1c1c1f", share: 14 },
];
export const ROOM = drawPatches({ patches: ROOM_PATCHES });
export const drawRoom = (width: number) => drawPatches({ patches: ROOM_PATCHES, width, height: Math.round((width * 9) / 16) });
