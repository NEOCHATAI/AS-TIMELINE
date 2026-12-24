// Colour tables from other apps: Autodesk .3dl, Adobe SpeedGrade .look, and
// HaldCLUT pictures. Each becomes the same cube as a .cube file.

import { fitLut, parseCube, type ParsedLut } from "./cube-lut";

const MAX_STEPS = 256;

/**
 * .3dl (Lustre, Flame, Nuke): whole numbers, blue changing fastest. An optional
 * first line of numbers says where the input steps sit.
 */
export function parse3dl(text: string, name = "LUT"): ParsedLut {
	const rows: number[][] = [];
	let shaper: number[] | null = null;
	let bits = 0;
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.replace(/[#<].*/, "").trim();
		if (!line) continue;
		const mesh = /^mesh\s+\d+\s+(\d+)/i.exec(line);
		if (mesh) bits = Number(mesh[1]);
		if (!/^[-+\d.]/.test(line)) continue;
		const numbers = line.split(/\s+/).map(Number);
		if (!numbers.every(Number.isFinite)) continue;
		if (numbers.length === 3) rows.push(numbers);
		else if (numbers.length > 3 && !shaper && rows.length === 0) shaper = numbers;
	}
	const size = Math.round(Math.cbrt(rows.length));
	if (size < 2 || size ** 3 !== rows.length) throw new Error(`This .3dl has ${rows.length} colours, which isn't a whole cube.`);
	if (size > MAX_STEPS) throw new Error("This LUT is too big (over 256 steps).");

	let highest = 0;
	for (const row of rows) for (const value of row) if (value > highest) highest = value;
	if (highest <= 0) throw new Error("This .3dl only has black in it.");
	// The file rarely says how deep its numbers are, so take the depth they fit in.
	if (!bits || highest > 2 ** bits - 1) bits = [8, 10, 12, 14, 16].find((depth) => highest <= 2 ** depth - 1) ?? 16;
	const top = highest <= 1 ? 1 : 2 ** bits - 1;

	const rgb = new Float32Array(rows.length * 3);
	let row = 0;
	for (let r = 0; r < size; r++) {
		for (let g = 0; g < size; g++) {
			for (let b = 0; b < size; b++) {
				const at = ((b * size + g) * size + r) * 3;
				for (let channel = 0; channel < 3; channel++) rgb[at + channel] = rows[row][channel] / top;
				row++;
			}
		}
	}
	const last = shaper?.at(-1) ?? 0;
	const even =
		!shaper ||
		shaper.length !== size ||
		last <= 0 ||
		shaper.every((value, index) => Math.abs(value / last - index / (size - 1)) < 0.02);
	const steps = shaper?.map((value) => value / last);
	return fitLut({ name, size, rgb }, even || !steps ? undefined : (value) => unevenPosition(value, steps));
}

/** Where a value sits between unevenly spaced steps, as 0..1 of the cube. */
function unevenPosition(value: number, steps: readonly number[]): number {
	for (let i = 1; i < steps.length; i++) {
		if (value > steps[i]) continue;
		const span = steps[i] - steps[i - 1];
		return (i - 1 + (span > 0 ? (value - steps[i - 1]) / span : 0)) / (steps.length - 1);
	}
	return 1;
}

/**
 * Adobe SpeedGrade / IRIDAS .look: XML with a cube of 32-bit numbers written
 * as hexadecimal, red changing fastest.
 */
export function parseLook(text: string, name = "LUT"): ParsedLut {
	const lut = /<LUT>([\s\S]*?)<\/LUT>/i.exec(text)?.[1];
	if (!lut) throw new Error("This .look has no colour table in it, only settings for SpeedGrade.");
	const size = Number.parseInt(/<size>\s*"?\s*(\d+)/i.exec(lut)?.[1] ?? "", 10);
	if (!(size >= 2 && size <= MAX_STEPS)) throw new Error("This .look has a colour table of an unreadable size.");
	const hex = (/<data>([\s\S]*?)<\/data>/i.exec(lut)?.[1] ?? "").replace(/[^0-9a-f]/gi, "");
	const count = size ** 3 * 3;
	if (hex.length !== count * 8) throw new Error("The colour table in this .look is incomplete.");
	const view = new DataView(new ArrayBuffer(4));
	const rgb = new Float32Array(count);
	for (let i = 0; i < count; i++) {
		view.setUint32(0, Number.parseInt(hex.slice(i * 8, i * 8 + 8), 16));
		const value = view.getFloat32(0, true);
		rgb[i] = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
	}
	return fitLut({ name: /<title>\s*"?([^"<]+)/i.exec(text)?.[1]?.trim() || name, size, rgb });
}

export interface Pixels {
	width: number;
	height: number;
	/** RGBA bytes, top row first. */
	data: ArrayLike<number>;
}

/** Steps a side of the cube in a HaldCLUT picture of this size, or null. */
export function haldSteps(width: number, height: number): number | null {
	const level = Math.round(Math.cbrt(width));
	return width === height && level >= 2 && level <= 16 && level ** 3 === width ? level * level : null;
}

/** HaldCLUT: the cube laid out as a square picture, red changing fastest. */
export function parseHald({ width, height, data }: Pixels, name = "LUT"): ParsedLut {
	const size = haldSteps(width, height);
	if (!size || data.length < width * height * 4) throw new Error("This picture isn't a HaldCLUT (they are square: 64, 512, 1728 ... pixels).");
	const rgb = new Float32Array(size ** 3 * 3);
	for (let i = 0; i < size ** 3; i++) {
		for (let channel = 0; channel < 3; channel++) rgb[i * 3 + channel] = data[i * 4 + channel] / 255;
	}
	return fitLut({ name, size, rgb });
}

/** How closely two lists of numbers follow each other, 0..1. */
function agreement(a: Float32Array, b: Float32Array): number {
	const mean = (list: Float32Array) => list.reduce((total, value) => total + value, 0) / list.length;
	const [middleA, middleB] = [mean(a), mean(b)];
	let [both, aa, bb] = [0, 0, 0];
	for (let i = 0; i < a.length; i++) {
		const [x, y] = [a[i] - middleA, b[i] - middleB];
		both += x * y;
		aa += x * x;
		bb += y * y;
	}
	return aa > 0 && bb > 0 ? (both * both) / (aa * bb) : 0;
}

/**
 * Tells a HaldCLUT from an ordinary square picture: its colours follow the
 * place each pixel has in the cube. Red and green change too quickly along a
 * row for a photo or a gradient to imitate them.
 */
export function looksLikeHald(pixels: Pixels): boolean {
	const size = haldSteps(pixels.width, pixels.height);
	if (!size) return false;
	const count = size ** 3;
	const samples = Math.min(4999, count);
	const place = [0, 1, 2].map(() => new Float32Array(samples));
	const color = [0, 1, 2].map(() => new Float32Array(samples));
	for (let i = 0; i < samples; i++) {
		// A large odd stride visits every part of the cube without a pattern.
		const at = (i * 7919) % count;
		place[0][i] = at % size;
		place[1][i] = Math.floor(at / size) % size;
		place[2][i] = Math.floor(at / size / size);
		for (let channel = 0; channel < 3; channel++) color[channel][i] = pixels.data[at * 4 + channel];
	}
	return color.some((values) => {
		const [r, g, b] = place.map((axis) => agreement(axis, values));
		return r + g + b > 0.6 && r + g > 0.08;
	});
}

export const LUT_EXTENSIONS = ["cube", "3dl", "look"] as const;

/** Any text LUT, chosen by the file's ending. */
export function parseLutText(fileName: string, text: string): ParsedLut {
	const name = fileName.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "") || "LUT";
	switch (fileName.split(".").at(-1)?.toLowerCase()) {
		case "3dl":
			return parse3dl(text, name);
		case "look":
			return parseLook(text, name);
		default:
			return parseCube(text, name);
	}
}
