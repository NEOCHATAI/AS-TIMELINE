// Looks for a remembered patch across a whole area of the picture, for when following it step by step failed.

import type { Patch } from "./patch";
import type { Pyramid } from "./pyramid";
import { scaleOf, type Similarity } from "./similarity";

const CANDIDATES = 5;
/** Limits the time one search may take; a small target is looked for closer by. */
const MOST_READS = 5e6;

/**
 * The places within `reach` pixels of `pose` where the picture looks most like `patch`, best first. Turn
 * and zoom stay as they are in `pose`; each place is good to about the spacing of the patch, so refine it
 * with `Patch.align` and check it with `Patch.inspect`.
 */
export function searchPatch({
	patch,
	pyramid,
	pose,
	reach,
}: {
	patch: Patch;
	pyramid: Pyramid;
	pose: Similarity;
	reach: number;
}): Similarity[] {
	const wanted = Math.round(Math.log2(Math.max(1, patch.spacing * scaleOf(pose))));
	const level = Math.min(pyramid.length - 1, wanted);
	const shrink = 2 ** level;
	const { data, width, height } = pyramid[level];

	const { count, px, py, values, weights } = patch;
	const offsetX = new Int32Array(count);
	const offsetY = new Int32Array(count);
	let left = 0;
	let right = 0;
	let top = 0;
	let bottom = 0;
	let total = 0;
	let sum = 0;
	let squares = 0;
	for (let i = 0; i < count; i++) {
		const x = Math.round((pose.a * px[i] - pose.b * py[i]) / shrink);
		const y = Math.round((pose.b * px[i] + pose.a * py[i]) / shrink);
		offsetX[i] = x;
		offsetY[i] = y;
		left = Math.min(left, x);
		right = Math.max(right, x);
		top = Math.min(top, y);
		bottom = Math.max(bottom, y);
		total += weights[i];
		sum += weights[i] * values[i];
		squares += weights[i] * values[i] * values[i];
	}
	if (total <= 0) return [];
	const mean = sum / total;
	const spread = Math.sqrt(Math.max(0, squares / total - mean * mean));
	if (spread < 0.5) return [];

	const most = Math.sqrt(MOST_READS / count) / 2;
	const limit = Math.ceil(Math.min(reach / shrink, Math.max(most, 4)));
	const centreX = Math.round(pose.tx / shrink);
	const centreY = Math.round(pose.ty / shrink);
	const x0 = Math.max(-left, centreX - limit);
	const x1 = Math.min(width - 1 - right, centreX + limit);
	const y0 = Math.max(-top, centreY - limit);
	const y1 = Math.min(height - 1 - bottom, centreY + limit);
	if (x1 < x0 || y1 < y0) return [];

	const columns = x1 - x0 + 1;
	const rows = y1 - y0 + 1;
	const likeness = new Float32Array(columns * rows);
	const offsets = Int32Array.from(offsetX, (x, i) => offsetY[i] * width + x);
	for (let row = 0; row < rows; row++) {
		for (let column = 0; column < columns; column++) {
			const at = (y0 + row) * width + x0 + column;
			let nowSum = 0;
			let nowSquares = 0;
			let products = 0;
			for (let i = 0; i < count; i++) {
				const value = data[at + offsets[i]];
				const weighted = weights[i] * value;
				nowSum += weighted;
				nowSquares += weighted * value;
				products += weighted * values[i];
			}
			const nowMean = nowSum / total;
			const nowSpread = Math.sqrt(Math.max(0, nowSquares / total - nowMean * nowMean));
			likeness[row * columns + column] =
				nowSpread < 0.5 ? 0 : (products / total - mean * nowMean) / (spread * nowSpread);
		}
	}

	// Best first, blanking the surroundings of each so the next one is somewhere else.
	const found: Similarity[] = [];
	const apart = Math.max(2, Math.round(Math.min(right - left, bottom - top) / 3));
	while (found.length < CANDIDATES) {
		let best = -1;
		for (let i = 0; i < likeness.length; i++) if (best < 0 || likeness[i] > likeness[best]) best = i;
		if (best < 0 || likeness[best] < 0.3) break;
		const column = best % columns;
		const row = (best - column) / columns;
		found.push({ ...pose, tx: (x0 + column) * shrink, ty: (y0 + row) * shrink });
		for (let y = Math.max(0, row - apart); y <= Math.min(rows - 1, row + apart); y++) {
			for (let x = Math.max(0, column - apart); x <= Math.min(columns - 1, column + apart); x++) {
				likeness[y * columns + x] = -1;
			}
		}
	}
	return found;
}
