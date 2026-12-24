// Remembers what a target looked like, and finds exactly where that look is in another picture.

import type { Pyramid } from "./pyramid";
import { compose, invert, scaleOf, type Similarity } from "./similarity";

export interface Inspection {
	/**
	 * How much of the target can be recognised, 0..1. Half of it hidden gives about 0.5, something
	 * unrelated about 0.1, or up to 0.45 after aligning to it.
	 */
	presence: number;
	/** Per block of the patch how well it matches, 1 at best. Zero or less is unrelated. */
	blocks: Float32Array;
}

const MAX_STEPS = 15;
const SETTLED_PIXELS = 0.005;
/** The rim of the box often shows background, so it counts less than the middle. */
const RIM_FADE = 1.1;
const MOST_BLOCKS_PER_SIDE = 4;
export const MOST_BLOCKS = MOST_BLOCKS_PER_SIDE ** 2;
const LEAST_POINTS_PER_BLOCK_SIDE = 5;
/** A block that matches worse than this is covered by something, or was background all along. */
export const BLOCK_MATCHES = 0.35;
/** From here on a block counts fully; in between it may be half covered, and counts for less. */
const BLOCK_MATCHES_WELL = 0.85;
/** Mean squared brightness step per pixel under which a block is just plain. */
const PLAIN = 0.15;

/**
 * Places on the target are measured from its middle, in pixels of the frame it was picked in. A pose maps
 * them to a picture, so a pose's (tx, ty) is where the middle of the target is.
 */
export class Patch {
	readonly spacing: number;
	readonly count: number;
	readonly px: Float32Array;
	readonly py: Float32Array;
	readonly values: Float32Array;
	readonly weights: Float32Array;
	/** Contrast (standard deviation) in grey levels. Near zero means there is nothing to hold on to. */
	readonly contrast: number;
	/** Parts it is checked in, up to 16. The fewer there are, the easier a wrong place passes by luck. */
	readonly blockCount: number;
	private readonly columns: number;
	private readonly rows: number;
	private readonly stepX: number;
	private readonly stepY: number;
	private readonly slopeX: Float32Array;
	private readonly slopeY: Float32Array;
	private readonly samples: Float32Array;
	private readonly blockWeights: Float32Array;
	private readonly blockOf: Uint8Array;
	private readonly radius: number;

	constructor({
		pyramid,
		pose,
		width,
		height,
		spacing,
	}: {
		pyramid: Pyramid;
		pose: Similarity;
		width: number;
		height: number;
		/** Distance between the remembered points, in target pixels. */
		spacing: number;
	}) {
		const columns = Math.max(3, Math.round(width / spacing) + 1);
		const rows = Math.max(3, Math.round(height / spacing) + 1);
		const stepX = width / (columns - 1);
		const stepY = height / (rows - 1);
		const count = columns * rows;
		this.spacing = spacing;
		this.count = count;
		this.columns = columns;
		this.rows = rows;
		this.stepX = stepX;
		this.stepY = stepY;
		this.radius = Math.hypot(width, height) / 2;
		this.px = new Float32Array(count);
		this.py = new Float32Array(count);
		this.values = new Float32Array(count);
		this.weights = new Float32Array(count);
		this.slopeX = new Float32Array(count);
		this.slopeY = new Float32Array(count);
		this.samples = new Float32Array(count);
		this.blockWeights = new Float32Array(count);
		this.blockOf = new Uint8Array(count);
		const blocks = (points: number) =>
			Math.min(MOST_BLOCKS_PER_SIDE, Math.max(1, Math.floor(points / LEAST_POINTS_PER_BLOCK_SIDE)));
		const across = blocks(columns);
		const down = blocks(rows);
		this.blockCount = across * down;

		// One ring more than is remembered, for the slopes.
		const wide = columns + 2;
		const ring = new Float32Array(wide * (rows + 2));
		const read = createReader({ pyramid, pose, spacing });
		for (let row = 0; row < rows + 2; row++) {
			for (let column = 0; column < wide; column++) {
				ring[row * wide + column] = read((column - 1) * stepX - width / 2, (row - 1) * stepY - height / 2);
			}
		}
		let total = 0;
		let sum = 0;
		let squares = 0;
		for (let row = 0, i = 0; row < rows; row++) {
			for (let column = 0; column < columns; column++, i++) {
				const at = (row + 1) * wide + column + 1;
				const x = column * stepX - width / 2;
				const y = row * stepY - height / 2;
				this.px[i] = x;
				this.py[i] = y;
				this.blockOf[i] =
					Math.floor((row * down) / rows) * across + Math.floor((column * across) / columns);
				const slopeX = (ring[at + 1] - ring[at - 1]) / (2 * stepX);
				const slopeY = (ring[at + wide] - ring[at - wide]) / (2 * stepY);
				// Part of the box may be outside the picture; that part isn't remembered.
				if (Number.isNaN(ring[at] + slopeX + slopeY)) continue;
				const weight = Math.exp(-RIM_FADE * ((2 * x) / width) ** 2 - RIM_FADE * ((2 * y) / height) ** 2);
				this.weights[i] = weight;
				this.values[i] = ring[at];
				this.slopeX[i] = slopeX;
				this.slopeY[i] = slopeY;
				total += weight;
				sum += weight * ring[at];
				squares += weight * ring[at] ** 2;
			}
		}
		this.contrast = total > 0 ? Math.sqrt(Math.max(0, squares / total - (sum / total) ** 2)) : 0;
	}

	/**
	 * Shifts, turns and zooms `pose` until the picture looks as much like the patch as it can. Relies on the
	 * blocks that match, so what covers the others can't pull it aside.
	 */
	align({ pyramid, pose, blocks }: { pyramid: Pyramid; pose: Similarity; blocks?: Float32Array }): Similarity {
		let current = pose;
		let atStart = 0;
		for (let step = 0; step < MAX_STEPS; step++) {
			const { likeness, change } = this.compare({ pyramid, pose: current, blocks });
			if (step === 0) atStart = likeness;
			// It is sliding off to somewhere worse.
			if (!change || likeness < atStart - 0.1) return pose;
			const [growth, turn, x, y] = change;
			const size = Math.hypot(growth, turn) + Math.hypot(x, y);
			if (!(size < this.radius * 0.3)) return pose;
			// The patch would have to move by `change` to look like the picture, so the pose moves back by it.
			const moved = { a: 1 + growth / this.radius, b: turn / this.radius, tx: x, ty: y };
			current = compose({ first: invert(moved), second: current });
			if (size * scaleOf(current) < SETTLED_PIXELS) break;
		}
		return current;
	}

	/**
	 * Checks block by block whether the target is really there. This compares where the picture gets lighter
	 * and darker rather than the brightness itself: any two smooth blobs can be made to look alike, but
	 * their details don't line up.
	 */
	inspect({ pyramid, pose }: { pyramid: Pyramid; pose: Similarity }): Inspection {
		const { columns, rows, stepX, stepY, weights, samples, slopeX, slopeY, blockOf, blockCount } = this;
		this.sample({ pyramid, pose });
		const products = new Float64Array(blockCount);
		const squaresWas = new Float64Array(blockCount);
		const squaresNow = new Float64Array(blockCount);
		const seen = new Float64Array(blockCount);
		const all = new Float64Array(blockCount);
		for (let row = 1; row < rows - 1; row++) {
			for (let column = 1; column < columns - 1; column++) {
				const i = row * columns + column;
				const weight = weights[i];
				if (weight === 0) continue;
				const block = blockOf[i];
				all[block] += weight;
				const nowX = (samples[i + 1] - samples[i - 1]) / (2 * stepX);
				const nowY = (samples[i + columns] - samples[i - columns]) / (2 * stepY);
				if (Number.isNaN(nowX + nowY)) continue;
				seen[block] += weight;
				products[block] += weight * (slopeX[i] * nowX + slopeY[i] * nowY);
				squaresWas[block] += weight * (slopeX[i] * slopeX[i] + slopeY[i] * slopeY[i]);
				squaresNow[block] += weight * (nowX * nowX + nowY * nowY);
			}
		}
		const blocks = new Float32Array(blockCount);
		let present = 0;
		let total = 0;
		for (let block = 0; block < blockCount; block++) {
			if (all[block] === 0) continue;
			const isPlain =
				seen[block] > 0 &&
				squaresWas[block] < PLAIN * seen[block] &&
				squaresNow[block] < PLAIN * seen[block];
			// Plain then and plain now: no evidence either way.
			if (isPlain) {
				blocks[block] = 1;
				continue;
			}
			const match = products[block] / Math.sqrt(squaresWas[block] * squaresNow[block] + 1e-12);
			blocks[block] = match;
			present += Math.max(0, match) * seen[block];
			total += all[block];
		}
		return { presence: total > 0 ? present / total : 0, blocks };
	}

	private sample({ pyramid, pose }: { pyramid: Pyramid; pose: Similarity }): void {
		const read = createReader({ pyramid, pose, spacing: this.spacing });
		for (let i = 0; i < this.count; i++) this.samples[i] = read(this.px[i], this.py[i]);
	}

	/**
	 * How alike patch and picture are at `pose` (normalised cross-correlation), and the Gauss-Newton step, in
	 * target pixels, that should improve it.
	 */
	private compare({ pyramid, pose, blocks }: { pyramid: Pyramid; pose: Similarity; blocks?: Float32Array }): {
		likeness: number;
		change: [number, number, number, number] | null;
	} {
		const { px, py, values, samples, slopeX, slopeY, blockOf, count, radius } = this;
		this.sample({ pyramid, pose });
		let weights = this.weights;
		if (blocks) {
			weights = this.blockWeights;
			for (let i = 0; i < count; i++) {
				const match = (blocks[blockOf[i]] - BLOCK_MATCHES) / (BLOCK_MATCHES_WELL - BLOCK_MATCHES);
				weights[i] = this.weights[i] * Math.min(1, Math.max(0, match));
			}
		}
		let total = 0;
		let sumWas = 0;
		let sumNow = 0;
		let squaresWas = 0;
		let squaresNow = 0;
		let products = 0;
		for (let i = 0; i < count; i++) {
			const weight = weights[i];
			if (weight === 0) samples[i] = Number.NaN;
			const now = samples[i];
			if (Number.isNaN(now)) continue;
			const was = values[i];
			total += weight;
			sumWas += weight * was;
			sumNow += weight * now;
			squaresWas += weight * was * was;
			squaresNow += weight * now * now;
			products += weight * was * now;
		}
		if (total <= 0) return { likeness: 0, change: null };
		const meanWas = sumWas / total;
		const meanNow = sumNow / total;
		const spreadWas = Math.sqrt(Math.max(0, squaresWas / total - meanWas * meanWas));
		const spreadNow = Math.sqrt(Math.max(0, squaresNow / total - meanNow * meanNow));
		if (spreadWas < 0.5 || spreadNow < 0.5) return { likeness: 0, change: null };
		const likeness = (products / total - meanWas * meanNow) / (spreadWas * spreadNow);

		// Places that differ far more than the rest, such as background in a corner of the box, hardly count.
		let away = 0;
		for (let i = 0; i < count; i++) {
			if (Number.isNaN(samples[i])) continue;
			samples[i] = (samples[i] - meanNow) / spreadNow - (values[i] - meanWas) / spreadWas;
			away += weights[i] * Math.abs(samples[i]);
		}
		const usual = Math.max(1e-6, (2.5 * away) / total) ** 2;

		const h = new Float64Array(16);
		const g = new Float64Array(4);
		for (let i = 0; i < count; i++) {
			const residual = samples[i];
			if (Number.isNaN(residual)) continue;
			const weight = weights[i] / (1 + (residual * residual) / usual) ** 2;
			const sx = slopeX[i] / spreadWas;
			const sy = slopeY[i] / spreadWas;
			const x = px[i] / radius;
			const y = py[i] / radius;
			const growth = sx * x + sy * y;
			const turn = sy * x - sx * y;
			const difference = weight * residual;
			g[0] += growth * difference;
			g[1] += turn * difference;
			g[2] += sx * difference;
			g[3] += sy * difference;
			const wg = weight * growth;
			const wt = weight * turn;
			const wx = weight * sx;
			h[0] += wg * growth;
			h[1] += wg * turn;
			h[2] += wg * sx;
			h[3] += wg * sy;
			h[5] += wt * turn;
			h[6] += wt * sx;
			h[7] += wt * sy;
			h[10] += wx * sx;
			h[11] += wx * sy;
			h[15] += weight * sy * sy;
		}
		// A touch of resistance, so a direction the texture says nothing about stays put.
		const damping = 1e-3 * (h[0] + h[5] + h[10] + h[15]);
		for (let d = 0; d < 4; d++) h[d * 5] += damping;
		return { likeness, change: solveSymmetric4(h, g) };
	}
}

/**
 * Reads the picture at places on the target, from the pyramid levels whose pixels are about as far apart as
 * those places are, blended so that nothing jumps when a growing target moves on to the next level. Gives
 * NaN outside the picture.
 */
function createReader({ pyramid, pose, spacing }: { pyramid: Pyramid; pose: Similarity; spacing: number }) {
	const depth = Math.min(pyramid.length - 1, Math.max(0, Math.log2(Math.max(1e-6, spacing * scaleOf(pose)))));
	const level = Math.min(pyramid.length - 1, Math.floor(depth + 0.05));
	const share = depth - level;
	const one = createLevelReader({ pyramid, pose, level });
	if (share < 0.05 || level + 1 >= pyramid.length) return one;
	const next = createLevelReader({ pyramid, pose, level: level + 1 });
	return (px: number, py: number) => (1 - share) * one(px, py) + share * next(px, py);
}

function createLevelReader({ pyramid, pose, level }: { pyramid: Pyramid; pose: Similarity; level: number }) {
	const shrink = 1 / 2 ** level;
	const { data, width, height } = pyramid[level];
	const a = pose.a * shrink;
	const b = pose.b * shrink;
	const tx = pose.tx * shrink;
	const ty = pose.ty * shrink;
	return (px: number, py: number): number => {
		const x = a * px - b * py + tx;
		const y = b * px + a * py + ty;
		if (!(x >= 0 && y >= 0 && x <= width - 1 && y <= height - 1)) return Number.NaN;
		const left = Math.min(width - 2, Math.floor(x));
		const top = Math.min(height - 2, Math.floor(y));
		const fx = x - left;
		const fy = y - top;
		const at = top * width + left;
		return (
			(1 - fy) * ((1 - fx) * data[at] + fx * data[at + 1]) +
			fy * ((1 - fx) * data[at + width] + fx * data[at + width + 1])
		);
	};
}

/** Cholesky. Only the upper triangle of `h` is read. Null when it has no unique answer. */
function solveSymmetric4(h: Float64Array, g: Float64Array): [number, number, number, number] | null {
	const l = new Float64Array(16);
	for (let row = 0; row < 4; row++) {
		for (let column = 0; column <= row; column++) {
			let value = h[column * 4 + row];
			for (let k = 0; k < column; k++) value -= l[row * 4 + k] * l[column * 4 + k];
			if (row !== column) {
				l[row * 4 + column] = value / l[column * 5];
				continue;
			}
			if (value <= 1e-12) return null;
			l[row * 5] = Math.sqrt(value);
		}
	}
	const y = new Float64Array(4);
	for (let row = 0; row < 4; row++) {
		let value = g[row];
		for (let k = 0; k < row; k++) value -= l[row * 4 + k] * y[k];
		y[row] = value / l[row * 5];
	}
	const x: [number, number, number, number] = [0, 0, 0, 0];
	for (let row = 3; row >= 0; row--) {
		let value = y[row];
		for (let k = row + 1; k < 4; k++) value -= l[k * 4 + row] * x[k];
		x[row] = value / l[row * 5];
	}
	return x;
}
