// Where people look in a frame, worked out from the picture alone: things that
// move by themselves, skin with detail in it (faces, more than walls), colours
// that stand out from the edges of the frame, and what is in focus. The distance
// from the colours at the frame's edge follows Wei et al., "Geodesic saliency
// using background priors" (2012), in its simplest form.

import { clamp, luma, oklab, type Rgb, smoothstep } from "@/grading/color-math";
import type { ColorFrame } from "@/grading/samples";
import { skinLikenessOfLab } from "@/skin/skin-model";

/** Cells along the longer side of the picture. */
const CELLS = 32;
/** Camera movement between two looked-at frames that can be told from things moving, as a share of the longer side. */
const REACH = 0.07;

const WEIGHT = { anything: 0.12, color: 0.45, focus: 0.35, skin: 1.5, motion: 1.2 };

/** How much each part of the picture draws the eye. Adds up to 1. */
export interface Attention {
	columns: number;
	rows: number;
	weights: Float32Array;
}

/** What is kept of a frame to compare the next one with. */
export interface Seen {
	frame: ColorFrame;
	light: Float32Array;
}

export function gridOf({ width, height }: { width: number; height: number }): { columns: number; rows: number } {
	const scale = CELLS / Math.max(width, height);
	return { columns: Math.max(1, Math.round(width * scale)), rows: Math.max(1, Math.round(height * scale)) };
}

export function lookAt({ frame, previous }: { frame: ColorFrame; previous: Seen | null }): { attention: Attention; seen: Seen } {
	const { width, height, rgba } = frame;
	const { columns, rows } = gridOf(frame);
	const cells = columns * rows;
	const cellOf = (x: number, y: number) => Math.min(rows - 1, Math.floor((y * rows) / height)) * columns + Math.min(columns - 1, Math.floor((x * columns) / width));

	const light = new Float32Array(width * height);
	const lab = new Float32Array(cells * 3);
	const skin = new Float32Array(cells);
	const detail = new Float32Array(cells);
	const count = new Float32Array(cells);
	const colors = new Float32Array(cells);
	const color: Rgb = [0, 0, 0];
	for (let y = 0, at = 0; y < height; y++) {
		for (let x = 0; x < width; x++, at++) {
			for (let c = 0; c < 3; c++) color[c] = rgba[at * 4 + c] / 255;
			light[at] = luma(color[0], color[1], color[2]);
			const cell = cellOf(x, y);
			count[cell]++;
			// Colour is slow to work out, and every second pixel both ways tells the same.
			if ((x & 1) === 0 && (y & 1) === 0) {
				const seen = oklab(color);
				for (let c = 0; c < 3; c++) lab[cell * 3 + c] += seen[c];
				skin[cell] += skinLikenessOfLab(seen);
				colors[cell]++;
			}
			const left = x > 0 ? Math.abs(light[at] - light[at - 1]) : 0;
			const up = y > 0 ? Math.abs(light[at] - light[at - width]) : 0;
			detail[cell] += left + up;
		}
	}
	for (let cell = 0; cell < cells; cell++) {
		for (let c = 0; c < 3; c++) lab[cell * 3 + c] /= Math.max(1, colors[cell]);
		skin[cell] /= Math.max(1, colors[cell]);
		detail[cell] /= Math.max(1, count[cell]);
	}

	const standsOut = awayFromEdges({ lab, columns, rows });
	const inFocus = relativeTo({ values: detail, share: 0.9, least: 0.02 });
	const moving = previous ? movement({ light, previous, width, height, cells, cellOf, count }) : new Float32Array(cells);
	// Sand, wood and warm walls are the colour of skin too, but fill much more of the frame.
	const skinShare = skin.reduce((sum, value) => sum + value, 0) / cells;
	const isPeople = 1 - smoothstep(0.35, 0.65, skinShare);

	const draws = new Float32Array(cells);
	for (let row = 0, cell = 0; row < rows; row++) {
		for (let column = 0; column < columns; column++, cell++) {
			const upper = 1 - 0.4 * smoothstep(0, 0.45, (row + 0.5) / rows - 0.5);
			const face = skin[cell] * upper * Math.max(isPeople, standsOut[cell]) * smoothstep(0.004, 0.03, around({ values: detail, column, row, columns, rows }));
			draws[cell] = WEIGHT.color * standsOut[cell] + WEIGHT.focus * inFocus[cell] + WEIGHT.skin * face + WEIGHT.motion * moving[cell];
		}
	}
	const usual = medianOf(draws);
	const weights = draws.map((draw, cell) => {
		const x = ((cell % columns) + 0.5) / columns - 0.5;
		const y = (Math.floor(cell / columns) + 0.5) / rows - 0.5;
		const middle = 0.4 + 0.6 * Math.exp(-((x / 0.3) ** 2) - (y / 0.4) ** 2);
		// Squared, so that one clear subject outweighs a lot of nothing much.
		return middle * (WEIGHT.anything + Math.max(0, draw - usual * 0.7)) ** 2;
	});
	return { attention: { columns, rows, weights: normalized(weights) }, seen: { frame, light } };
}

/** What is known beats what is guessed: most of the attention goes to these cells. `known` holds 0..1 for each cell. */
export function focusOn({ attention, known, trust = 0.9 }: { attention: Attention; known: Float32Array; trust?: number }): Attention {
	const total = known.reduce((sum, value) => sum + value, 0);
	if (total <= 0) return attention;
	return { ...attention, weights: attention.weights.map((weight, cell) => weight * (1 - trust) + (known[cell] / total) * trust) };
}

/** The cells a box lies on. Everything in fractions of the picture, x and y in the middle of the box. */
export function cellsInBox({ columns, rows, x, y, width, height }: { columns: number; rows: number; x: number; y: number; width: number; height: number }): Float32Array {
	const overlap = (from: number, to: number, cell: number, cells: number) => Math.max(0, Math.min(to, (cell + 1) / cells) - Math.max(from, cell / cells)) * cells;
	return Float32Array.from({ length: columns * rows }, (_, cell) => {
		const [column, row] = [cell % columns, Math.floor(cell / columns)];
		return overlap(x - width / 2, x + width / 2, column, columns) * overlap(y - height / 2, y + height / 2, row, rows);
	});
}

/** How bright each cell of a black and white picture is, 0..1. */
export function cellsOfMatte({ frame, columns, rows }: { frame: ColorFrame; columns: number; rows: number }): Float32Array {
	const sum = new Float32Array(columns * rows);
	const count = new Float32Array(columns * rows);
	for (let y = 0; y < frame.height; y++) {
		for (let x = 0; x < frame.width; x++) {
			const cell = Math.min(rows - 1, Math.floor((y * rows) / frame.height)) * columns + Math.min(columns - 1, Math.floor((x * columns) / frame.width));
			sum[cell] += frame.rgba[(y * frame.width + x) * 4] / 255;
			count[cell]++;
		}
	}
	return sum.map((value, cell) => (count[cell] > 0 ? value / count[cell] : 0));
}

const medianOf = (values: Float32Array): number => Float32Array.from(values).sort()[values.length >> 1];

function normalized(weights: Float32Array): Float32Array {
	const total = weights.reduce((sum, value) => sum + value, 0);
	return total > 0 ? weights.map((value) => value / total) : weights.fill(1 / weights.length);
}

/** Values against a high percentile of them, 0..1. */
function relativeTo({ values, share, least }: { values: Float32Array; share: number; least: number }): Float32Array {
	const sorted = Float32Array.from(values).sort();
	const top = Math.max(least, sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]);
	return values.map((value) => Math.min(1, value / top));
}

function awayFromEdges({ lab, columns, rows }: { lab: Float32Array; columns: number; rows: number }): Float32Array {
	const cells = columns * rows;
	const edge: number[] = [];
	for (let cell = 0; cell < cells; cell++) {
		const [column, row] = [cell % columns, Math.floor(cell / columns)];
		// Not the bottom: people are usually cut off there.
		if (row === 0 || column === 0 || column === columns - 1) edge.push(cell);
	}
	const away = new Float32Array(cells);
	const distances = new Float32Array(edge.length);
	for (let cell = 0; cell < cells; cell++) {
		for (const [index, other] of edge.entries()) {
			const [l, a, b] = [lab[cell * 3] - lab[other * 3], 2 * (lab[cell * 3 + 1] - lab[other * 3 + 1]), 2 * (lab[cell * 3 + 2] - lab[other * 3 + 2])];
			distances[index] = l * l + a * a + b * b;
		}
		distances.sort();
		// The nearest few: enough that the colour is really part of the surroundings.
		away[cell] = Math.sqrt(distances[Math.floor(edge.length * 0.12)]);
	}
	return relativeTo({ values: away, share: 0.95, least: 0.12 });
}

function around({ values, column, row, columns, rows }: { values: Float32Array; column: number; row: number; columns: number; rows: number }): number {
	let sum = 0;
	let count = 0;
	for (let y = Math.max(0, row - 1); y <= Math.min(rows - 1, row + 1); y++) {
		for (let x = Math.max(0, column - 1); x <= Math.min(columns - 1, column + 1); x++) {
			sum += values[y * columns + x];
			count++;
		}
	}
	return sum / count;
}

/** What changed since the frame before, beyond the camera's own movement. */
function movement({
	light,
	previous,
	width,
	height,
	cells,
	cellOf,
	count,
}: {
	light: Float32Array;
	previous: Seen;
	width: number;
	height: number;
	cells: number;
	cellOf: (x: number, y: number) => number;
	count: Float32Array;
}): Float32Array {
	const none = new Float32Array(cells);
	if (previous.frame.width !== width || previous.frame.height !== height) return none;
	const before = previous.light;
	const { dx, dy } = cameraShift({ light, before, width, height });
	const changed = new Float32Array(cells);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const from = clamp(y + dy, 0, height - 1) * width + clamp(x + dx, 0, width - 1);
			changed[cellOf(x, y)] += Math.abs(light[y * width + x] - before[from]);
		}
	}
	for (let cell = 0; cell < cells; cell++) changed[cell] /= Math.max(1, count[cell]);
	const usual = medianOf(changed);
	// Everything changed: a cut, a flash or a shake says nothing about what moves.
	if (usual > 0.08) return none;
	return changed.map((value) => smoothstep(0.01, 0.07, value - usual));
}

/** The shift of the whole picture that explains most of what changed, in whole pixels. */
function cameraShift({ light, before, width, height }: { light: Float32Array; before: Float32Array; width: number; height: number }): { dx: number; dy: number } {
	const reach = Math.round(Math.max(width, height) * REACH);
	const differenceAt = (dx: number, dy: number) => {
		let sum = 0;
		let count = 0;
		for (let y = Math.max(0, -dy); y < Math.min(height, height - dy); y += 3) {
			for (let x = Math.max(0, -dx); x < Math.min(width, width - dx); x += 3) {
				// Capped, so that something big walking by doesn't pass for the camera.
				sum += Math.min(0.15, Math.abs(light[y * width + x] - before[(y + dy) * width + x + dx]));
				count++;
			}
		}
		return count > 0 ? sum / count : 1;
	};
	let best = { dx: 0, dy: 0, difference: differenceAt(0, 0) * 0.92 };
	const consider = (dx: number, dy: number) => {
		if (Math.abs(dx) > reach || Math.abs(dy) > reach) return;
		const difference = differenceAt(dx, dy);
		if (difference < best.difference) best = { dx, dy, difference };
	};
	for (let dy = -reach; dy <= reach; dy += 2) for (let dx = -reach; dx <= reach; dx += 2) consider(dx, dy);
	const { dx: x, dy: y } = best;
	for (let dy = y - 1; dy <= y + 1; dy++) for (let dx = x - 1; dx <= x + 1; dx++) consider(dx, dy);
	return best;
}
