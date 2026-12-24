// Follows points from one picture to the next (pyramidal Lucas-Kanade), and drops the ones it can't trust.

import type { Pyramid } from "./pyramid";
import type { GrayImage } from "./types";

const MAX_RADIUS = 10;
const MAX_WINDOW = (2 * MAX_RADIUS + 1) ** 2;
const MAX_BORDERED = (2 * MAX_RADIUS + 3) ** 2;
/** A level only has to bring the next larger one close, so only full size is refined to the end. */
const STEPS = [10, 6, 5];
const SETTLED_PIXELS = [0.01, 0.05, 0.1];
/** The way back starts from the answer, so it needs no more than the largest levels. */
const RETURN_LEVELS = 2;
/** Mean squared brightness step in the weaker direction; below it a point can slide along an edge. */
const LEAST_TEXTURE = 0.4;

// Shared by all calls: this runs hundreds of times per frame and must not allocate.
const bordered = new Float32Array(MAX_BORDERED);
const before = new Float32Array(MAX_WINDOW);
const gradientX = new Float32Array(MAX_WINDOW);
const gradientY = new Float32Array(MAX_WINDOW);
const after = new Float32Array(MAX_WINDOW);

/** Pixels around (centreX, centreY), interpolated. Beyond the edge the last pixel repeats. */
function readWindow(
	{ data, width, height }: GrayImage,
	centreX: number,
	centreY: number,
	radius: number,
	out: Float32Array,
): void {
	const left = Math.floor(centreX);
	const top = Math.floor(centreY);
	const fx = centreX - left;
	const fy = centreY - top;
	const w00 = (1 - fx) * (1 - fy);
	const w10 = fx * (1 - fy);
	const w01 = (1 - fx) * fy;
	const w11 = fx * fy;
	const size = 2 * radius + 1;
	const x0 = left - radius;
	const y0 = top - radius;
	if (x0 >= 0 && y0 >= 0 && x0 + size < width && y0 + size < height) {
		for (let row = 0, to = 0; row < size; row++) {
			let at = (y0 + row) * width + x0;
			for (let column = 0; column < size; column++, at++, to++) {
				out[to] = w00 * data[at] + w10 * data[at + 1] + w01 * data[at + width] + w11 * data[at + width + 1];
			}
		}
		return;
	}
	const inX = (x: number) => (x < 0 ? 0 : x >= width ? width - 1 : x);
	const inY = (y: number) => (y < 0 ? 0 : y >= height ? height - 1 : y) * width;
	for (let row = 0, to = 0; row < size; row++) {
		const upper = inY(y0 + row);
		const lower = inY(y0 + row + 1);
		for (let column = 0; column < size; column++, to++) {
			const near = inX(x0 + column);
			const far = inX(x0 + column + 1);
			out[to] = w00 * data[upper + near] + w10 * data[upper + far] + w01 * data[lower + near] + w11 * data[lower + far];
		}
	}
}

const found = { x: 0, y: 0, likeness: 0 };

/**
 * Where the surroundings of (x, y) went, starting the search at a shift of (guessX, guessY). Brightness and
 * contrast changes are cancelled out. The answer is left in `found`; false means there isn't a sure one.
 */
function followPoint(
	from: Pyramid,
	to: Pyramid,
	x: number,
	y: number,
	guessX: number,
	guessY: number,
	radius: number,
	levels: number,
): boolean {
	const size = 2 * radius + 1;
	const count = size * size;
	const wide = size + 2;
	let shiftX = guessX / 2 ** (levels - 1);
	let shiftY = guessY / 2 ** (levels - 1);

	for (let level = levels - 1; level >= 0; level--) {
		const shrink = 2 ** level;
		const px = x / shrink;
		const py = y / shrink;
		readWindow(from[level], px, py, radius + 1, bordered);
		let xx = 0;
		let xy = 0;
		let yy = 0;
		let sum = 0;
		let squares = 0;
		let sumX = 0;
		let sumY = 0;
		let slopedX = 0;
		let slopedY = 0;
		for (let row = 0, i = 0; row < size; row++) {
			let at = (row + 1) * wide + 1;
			for (let column = 0; column < size; column++, i++, at++) {
				const value = bordered[at];
				const gx = 0.5 * (bordered[at + 1] - bordered[at - 1]);
				const gy = 0.5 * (bordered[at + wide] - bordered[at - wide]);
				before[i] = value;
				gradientX[i] = gx;
				gradientY[i] = gy;
				xx += gx * gx;
				xy += gx * gy;
				yy += gy * gy;
				sum += value;
				squares += value * value;
				sumX += gx;
				sumY += gy;
				slopedX += gx * value;
				slopedY += gy * value;
			}
		}
		const texture = (0.5 * (xx + yy) - Math.sqrt((0.5 * (xx - yy)) ** 2 + xy * xy)) / count;
		if (texture < LEAST_TEXTURE) {
			if (level === 0) return false;
			// Too smooth when shrunk this far: leave it to the larger levels.
			shiftX *= 2;
			shiftY *= 2;
			continue;
		}
		const determinant = xx * yy - xy * xy;
		const mean = sum / count;
		const spread = Math.sqrt(Math.max(1e-6, squares / count - mean * mean));

		const target = to[level];
		const grade = Math.min(level, STEPS.length - 1);
		const settled = SETTLED_PIXELS[grade] ** 2;
		for (let step = 0; step < STEPS[grade]; step++) {
			const qx = px + shiftX;
			const qy = py + shiftY;
			if (qx < 0 || qy < 0 || qx > target.width - 1 || qy > target.height - 1) {
				if (level === 0) return false;
				break;
			}
			readWindow(target, qx, qy, radius, after);
			// Everything needed from both windows in one go; means and gain are worked in afterwards.
			let afterSum = 0;
			let afterSquares = 0;
			let products = 0;
			let afterX = 0;
			let afterY = 0;
			for (let i = 0; i < count; i++) {
				const value = after[i];
				afterSum += value;
				afterSquares += value * value;
				products += value * before[i];
				afterX += value * gradientX[i];
				afterY += value * gradientY[i];
			}
			const afterMean = afterSum / count;
			const afterSpread = Math.sqrt(Math.max(1e-6, afterSquares / count - afterMean * afterMean));
			const gain = Math.min(3, Math.max(1 / 3, spread / afterSpread));
			found.likeness = (products / count - mean * afterMean) / (spread * afterSpread);
			const bx = slopedX - mean * sumX - gain * (afterX - afterMean * sumX);
			const by = slopedY - mean * sumY - gain * (afterY - afterMean * sumY);
			const moveX = (yy * bx - xy * by) / determinant;
			const moveY = (xx * by - xy * bx) / determinant;
			shiftX += moveX;
			shiftY += moveY;
			if (moveX * moveX + moveY * moveY < settled) break;
		}
		if (level > 0) {
			shiftX *= 2;
			shiftY *= 2;
		}
	}
	found.x = x + shiftX;
	found.y = y + shiftY;
	return true;
}

export interface FollowedPoints {
	/** Where each point went, as x, y, x, y... */
	points: Float32Array;
	/** 1 for each point that can be trusted. */
	ok: Uint8Array;
}

/**
 * Follows `points` (x, y, x, y...) from one picture to another. Each is followed there and back again, and
 * only counts if it comes home to within `tolerance` pixels and still looks the same.
 */
export function followPoints({
	from,
	to,
	points,
	guess = { x: 0, y: 0 },
	radius = 7,
	tolerance = 0.5,
	leastLikeness = 0.8,
}: {
	from: Pyramid;
	to: Pyramid;
	points: ArrayLike<number>;
	guess?: { x: number; y: number };
	radius?: number;
	tolerance?: number;
	leastLikeness?: number;
}): FollowedPoints {
	const count = points.length >> 1;
	const out = new Float32Array(count * 2);
	const ok = new Uint8Array(count);
	const { width, height } = to[0];
	const reach = Math.min(MAX_RADIUS, radius);
	for (let i = 0; i < count; i++) {
		const x = points[i * 2];
		const y = points[i * 2 + 1];
		if (!followPoint(from, to, x, y, guess.x, guess.y, reach, from.length)) continue;
		const nx = found.x;
		const ny = found.y;
		if (found.likeness < leastLikeness) continue;
		// Windows that hang over the edge compare made-up pixels.
		if (nx < reach || ny < reach || nx > width - 1 - reach || ny > height - 1 - reach) continue;
		if (!followPoint(to, from, nx, ny, x - nx, y - ny, reach, Math.min(RETURN_LEVELS, from.length))) continue;
		if (Math.hypot(found.x - x, found.y - y) > tolerance) continue;
		out[i * 2] = nx;
		out[i * 2 + 1] = ny;
		ok[i] = 1;
	}
	return { points: out, ok };
}
