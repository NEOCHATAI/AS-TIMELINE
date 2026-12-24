// Finds spots that are easy to follow: corners, where the picture changes in every direction (Shi-Tomasi).

import type { GrayImage } from "./types";

export interface Region {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

const SUM_RADIUS = 2;
/** Weaker than this (mean squared brightness step) is noise or a flat wall. */
const LEAST_STRENGTH = 1.5;
/** Compared with the strongest corner in the picture. */
const LEAST_SHARE = 0.004;

/**
 * Up to `limit` corners inside `region` as x, y, x, y..., at least `distance` apart from each other and
 * from `taken`. The region is divided into a grid that is filled evenly, so one busy corner of the
 * picture can't claim them all.
 */
export function findFeatures({
	image,
	region = { left: 0, top: 0, right: image.width, bottom: image.height },
	limit,
	distance,
	taken = [],
}: {
	image: GrayImage;
	region?: Region;
	limit: number;
	distance: number;
	taken?: ArrayLike<number>;
}): number[] {
	const strengths = cornerStrength({ image, region });
	if (!strengths) return [];
	const { data, left, top, width, height } = strengths;

	let strongest = 0;
	for (let i = 0; i < data.length; i++) if (data[i] > strongest) strongest = data[i];
	const least = Math.max(LEAST_STRENGTH, strongest * LEAST_SHARE);

	const cell = Math.max(distance, Math.sqrt((width * height) / Math.max(1, limit)));
	const columns = Math.max(1, Math.ceil(width / cell));
	const rows = Math.max(1, Math.ceil(height / cell));
	const cells: Array<Array<{ x: number; y: number; strength: number }>> = Array.from(
		{ length: columns * rows },
		() => [],
	);
	for (let y = 1; y < height - 1; y++) {
		for (let x = 1; x < width - 1; x++) {
			const at = y * width + x;
			const strength = data[at];
			if (strength < least) continue;
			if (
				strength < data[at - 1] ||
				strength <= data[at + 1] ||
				strength < data[at - width] ||
				strength <= data[at + width]
			)
				continue;
			cells[Math.floor(y / cell) * columns + Math.floor(x / cell)].push({ x, y, strength });
		}
	}

	const nearby = createSpacing({ distance });
	for (let i = 0; i + 1 < taken.length; i += 2) nearby.add(taken[i], taken[i + 1]);
	for (const found of cells) found.sort((one, other) => other.strength - one.strength);

	// One per cell per round, so every part of the region gets its share before any gets seconds.
	const points: number[] = [];
	const next = new Uint32Array(cells.length);
	for (let isAdding = true; isAdding && points.length < limit * 2; ) {
		isAdding = false;
		for (let c = 0; c < cells.length && points.length < limit * 2; c++) {
			while (next[c] < cells[c].length) {
				const { x, y } = cells[c][next[c]++];
				if (nearby.isCrowded(x + left, y + top)) continue;
				nearby.add(x + left, y + top);
				points.push(x + left, y + top);
				isAdding = true;
				break;
			}
		}
	}
	return points;
}

/** Remembers points in squares of `distance`, so looking around one only takes its nine squares. */
function createSpacing({ distance }: { distance: number }) {
	const squares = new Map<string, number[]>();
	const square = (value: number) => Math.floor(value / distance);
	return {
		add(x: number, y: number) {
			const key = `${square(x)},${square(y)}`;
			const points = squares.get(key);
			if (points) points.push(x, y);
			else squares.set(key, [x, y]);
		},
		isCrowded(x: number, y: number) {
			for (let row = square(y) - 1; row <= square(y) + 1; row++) {
				for (let column = square(x) - 1; column <= square(x) + 1; column++) {
					const points = squares.get(`${column},${row}`) ?? [];
					for (let i = 0; i < points.length; i += 2) {
						if (Math.hypot(points[i] - x, points[i + 1] - y) < distance) return true;
					}
				}
			}
			return false;
		},
	};
}

/** The smaller eigenvalue of the gradient matrix around each pixel: large only where both directions vary. */
function cornerStrength({ image, region }: { image: GrayImage; region: Region }) {
	const left = Math.max(1, Math.floor(region.left));
	const top = Math.max(1, Math.floor(region.top));
	const width = Math.min(image.width - 1, Math.ceil(region.right)) - left;
	const height = Math.min(image.height - 1, Math.ceil(region.bottom)) - top;
	if (width < 3 || height < 3) return null;

	const size = width * height;
	const xx = new Float32Array(size);
	const xy = new Float32Array(size);
	const yy = new Float32Array(size);
	for (let y = 0; y < height; y++) {
		const row = (y + top) * image.width + left;
		for (let x = 0; x < width; x++) {
			const at = row + x;
			const gx = 0.5 * (image.data[at + 1] - image.data[at - 1]);
			const gy = 0.5 * (image.data[at + image.width] - image.data[at - image.width]);
			const i = y * width + x;
			xx[i] = gx * gx;
			xy[i] = gx * gy;
			yy[i] = gy * gy;
		}
	}
	const scratch = new Float32Array(size);
	for (const sums of [xx, xy, yy]) boxMean({ data: sums, scratch, width, height });

	const data = scratch;
	for (let i = 0; i < size; i++) {
		const mean = 0.5 * (xx[i] + yy[i]);
		const half = 0.5 * (xx[i] - yy[i]);
		data[i] = mean - Math.sqrt(half * half + xy[i] * xy[i]);
	}
	return { data, left, top, width, height };
}

/** Replaces each value with the mean of its neighbourhood. Outside counts as zero, which avoids edges. */
function boxMean({
	data,
	scratch,
	width,
	height,
}: {
	data: Float32Array;
	scratch: Float32Array;
	width: number;
	height: number;
}): void {
	const share = 1 / (SUM_RADIUS * 2 + 1);
	const smear = (
		from: Float32Array,
		to: Float32Array,
		lines: number,
		length: number,
		lineStep: number,
		step: number,
	) => {
		for (let line = 0; line < lines; line++) {
			const start = line * lineStep;
			let sum = 0;
			for (let i = 0; i < Math.min(SUM_RADIUS, length); i++) sum += from[start + i * step];
			for (let i = 0; i < length; i++) {
				if (i + SUM_RADIUS < length) sum += from[start + (i + SUM_RADIUS) * step];
				if (i - SUM_RADIUS - 1 >= 0) sum -= from[start + (i - SUM_RADIUS - 1) * step];
				to[start + i * step] = sum * share;
			}
		}
	};
	smear(data, scratch, height, width, width, 1);
	smear(scratch, data, width, height, 1, width);
}
