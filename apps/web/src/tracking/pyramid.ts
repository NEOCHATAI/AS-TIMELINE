// The same picture at full, half, quarter... size, so large movements can be found small and refined large.

import type { GrayImage } from "./types";

/** Level 0 is full size. A point at (x, y) sits at (x / 2, y / 2) one level up. */
export type Pyramid = GrayImage[];

const MAX_LEVELS = 5;
const SMALLEST_SIDE = 20;

export function buildPyramid({ data, width, height }: GrayImage): Pyramid {
	// A light blur first: it takes the edge off noise and makes in-between pixel values trustworthy.
	const levels: Pyramid = [{ data: blur({ data, width, height }), width, height }];
	while (levels.length < MAX_LEVELS) {
		const last = levels[levels.length - 1];
		if (Math.min(last.width, last.height) < SMALLEST_SIDE * 2) break;
		levels.push(halve(last));
	}
	return levels;
}

/** 1-2-1 blur in both directions. */
function blur({ data, width, height }: GrayImage): Float32Array {
	const across = new Float32Array(data.length);
	for (let y = 0; y < height; y++) {
		const row = y * width;
		const last = row + width - 1;
		for (let i = row + 1; i < last; i++) {
			across[i] = 0.25 * (data[i - 1] + data[i + 1]) + 0.5 * data[i];
		}
		across[row] = 0.75 * data[row] + 0.25 * data[Math.min(last, row + 1)];
		across[last] = 0.75 * data[last] + 0.25 * data[Math.max(row, last - 1)];
	}
	const out = new Float32Array(data.length);
	for (let y = 0; y < height; y++) {
		const row = y * width;
		const above = y > 0 ? row - width : row;
		const below = y < height - 1 ? row + width : row;
		for (let x = 0; x < width; x++) {
			out[row + x] = 0.25 * (across[above + x] + across[below + x]) + 0.5 * across[row + x];
		}
	}
	return out;
}

/** Blurs with 1-4-6-4-1 and keeps every second pixel. */
function halve({ data, width, height }: GrayImage): GrayImage {
	const halfWidth = (width + 1) >> 1;
	const halfHeight = (height + 1) >> 1;
	const inside = (x: number) => Math.min(width - 1, Math.max(0, x));
	const across = new Float32Array(halfWidth * height);
	for (let y = 0; y < height; y++) {
		const row = y * width;
		const out = y * halfWidth;
		for (let x = 1, at = row + 2; x < halfWidth - 1; x++, at += 2) {
			across[out + x] =
				0.0625 * (data[at - 2] + data[at + 2]) + 0.25 * (data[at - 1] + data[at + 1]) + 0.375 * data[at];
		}
		// The first and last look past the edge, where the last pixel repeats.
		for (const x of [0, halfWidth - 1]) {
			const at = x * 2;
			across[out + x] =
				0.0625 * (data[row + inside(at - 2)] + data[row + inside(at + 2)]) +
				0.25 * (data[row + inside(at - 1)] + data[row + inside(at + 1)]) +
				0.375 * data[row + at];
		}
	}
	const out = new Float32Array(halfWidth * halfHeight);
	for (let y = 0; y < halfHeight; y++) {
		const at = y * 2;
		const u2 = Math.max(0, at - 2) * halfWidth;
		const u1 = Math.max(0, at - 1) * halfWidth;
		const middle = at * halfWidth;
		const d1 = Math.min(height - 1, at + 1) * halfWidth;
		const d2 = Math.min(height - 1, at + 2) * halfWidth;
		const row = y * halfWidth;
		for (let x = 0; x < halfWidth; x++) {
			out[row + x] =
				0.0625 * (across[u2 + x] + across[d2 + x]) +
				0.25 * (across[u1 + x] + across[d1 + x]) +
				0.375 * across[middle + x];
		}
	}
	return { data: out, width: halfWidth, height: halfHeight };
}
