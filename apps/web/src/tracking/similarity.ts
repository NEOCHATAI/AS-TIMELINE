// Movement made of a shift, a turn and a zoom, and finding the one that most point pairs agree on.

/** Maps (x, y) to (a*x - b*y + tx, b*x + a*y + ty). With y pointing down, a positive turn is clockwise. */
export interface Similarity {
	a: number;
	b: number;
	tx: number;
	ty: number;
}

export const IDENTITY: Similarity = { a: 1, b: 0, tx: 0, ty: 0 };

export const scaleOf = ({ a, b }: Similarity) => Math.hypot(a, b);
export const radiansOf = ({ a, b }: Similarity) => Math.atan2(b, a);
export const degreesOf = (similarity: Similarity) => (radiansOf(similarity) * 180) / Math.PI;

export function similarityFrom({
	scale,
	degrees,
	tx,
	ty,
}: {
	scale: number;
	degrees: number;
	tx: number;
	ty: number;
}): Similarity {
	const radians = (degrees * Math.PI) / 180;
	return { a: scale * Math.cos(radians), b: scale * Math.sin(radians), tx, ty };
}

export function apply(s: Similarity, x: number, y: number): { x: number; y: number } {
	return { x: s.a * x - s.b * y + s.tx, y: s.b * x + s.a * y + s.ty };
}

/** The movement of doing `first`, then `second`. */
export function compose({ first, second }: { first: Similarity; second: Similarity }): Similarity {
	return {
		a: second.a * first.a - second.b * first.b,
		b: second.b * first.a + second.a * first.b,
		tx: second.a * first.tx - second.b * first.ty + second.tx,
		ty: second.b * first.tx + second.a * first.ty + second.ty,
	};
}

export function invert({ a, b, tx, ty }: Similarity): Similarity {
	const size = a * a + b * b;
	const ia = a / size;
	const ib = -b / size;
	return { a: ia, b: ib, tx: -(ia * tx - ib * ty), ty: -(ib * tx + ia * ty) };
}

/** Point pairs, as x, y, x, y... `weights` says how much each pair counts (all the same if left out). */
export interface PointPairs {
	from: ArrayLike<number>;
	to: ArrayLike<number>;
	weights?: ArrayLike<number>;
}

/** Least squares over all pairs, or null when they say nothing about turn and zoom (all in one spot). */
export function fitSimilarity({ from, to, weights }: PointPairs): Similarity | null {
	const count = from.length >> 1;
	let total = 0;
	let fx = 0;
	let fy = 0;
	let gx = 0;
	let gy = 0;
	for (let i = 0; i < count; i++) {
		const w = weights ? weights[i] : 1;
		total += w;
		fx += w * from[i * 2];
		fy += w * from[i * 2 + 1];
		gx += w * to[i * 2];
		gy += w * to[i * 2 + 1];
	}
	if (total <= 0) return null;
	fx /= total;
	fy /= total;
	gx /= total;
	gy /= total;
	let spread = 0;
	let along = 0;
	let across = 0;
	for (let i = 0; i < count; i++) {
		const w = weights ? weights[i] : 1;
		const x = from[i * 2] - fx;
		const y = from[i * 2 + 1] - fy;
		const u = to[i * 2] - gx;
		const v = to[i * 2 + 1] - gy;
		spread += w * (x * x + y * y);
		along += w * (x * u + y * v);
		across += w * (x * v - y * u);
	}
	if (spread < 1e-9 * total) return null;
	const a = along / spread;
	const b = across / spread;
	return { a, b, tx: gx - (a * fx - b * fy), ty: gy - (b * fx + a * fy) };
}

export interface RobustFit {
	similarity: Similarity;
	/** 1 for each pair that agrees with it. */
	inliers: Uint8Array;
	inlierCount: number;
	/** How much of all the weight agrees, 0..1. */
	share: number;
}

const ROUNDS = 150;
const REFITS = 4;

/**
 * RANSAC: tries movements given by two random pairs each, keeps the one most pairs agree with to within
 * `tolerance` pixels, then refits on those, trusting close ones more. The "random" picks are the same
 * every time, so the same clip always gives the same result.
 */
export function fitRobustSimilarity({
	from,
	to,
	weights,
	tolerance,
}: PointPairs & { tolerance: number }): RobustFit | null {
	const count = from.length >> 1;
	if (count < 2) return null;
	let seed = 12345;
	const pick = () => {
		seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
		return Math.floor((seed / 2 ** 32) * count);
	};
	const limit = tolerance * tolerance;
	const agreement = ({ a, b, tx, ty }: Similarity) => {
		let score = 0;
		for (let i = 0; i < count; i++) {
			const x = from[i * 2];
			const y = from[i * 2 + 1];
			const ex = a * x - b * y + tx - to[i * 2];
			const ey = b * x + a * y + ty - to[i * 2 + 1];
			const error = ex * ex + ey * ey;
			if (error < limit) score += (weights ? weights[i] : 1) * (1 - error / limit);
		}
		return score;
	};

	let best: Similarity | null = null;
	let bestScore = 0;
	for (let round = 0; round < ROUNDS; round++) {
		const i = pick();
		const j = pick();
		if (i === j) continue;
		const x = from[j * 2] - from[i * 2];
		const y = from[j * 2 + 1] - from[i * 2 + 1];
		const spread = x * x + y * y;
		if (spread < 1) continue;
		const u = to[j * 2] - to[i * 2];
		const v = to[j * 2 + 1] - to[i * 2 + 1];
		const a = (x * u + y * v) / spread;
		const b = (x * v - y * u) / spread;
		const candidate = {
			a,
			b,
			tx: to[i * 2] - (a * from[i * 2] - b * from[i * 2 + 1]),
			ty: to[i * 2 + 1] - (b * from[i * 2] + a * from[i * 2 + 1]),
		};
		const score = agreement(candidate);
		if (score > bestScore) {
			bestScore = score;
			best = candidate;
		}
	}
	if (!best) return null;

	const trust = new Float64Array(count);
	for (let refit = 0; refit < REFITS; refit++) {
		for (let i = 0; i < count; i++) {
			const error = squaredError({ similarity: best, from, to, i });
			// Tukey's weight: fades to nothing at the tolerance instead of cutting off hard.
			const closeness = error < limit ? (1 - error / limit) ** 2 : 0;
			trust[i] = closeness * (weights ? weights[i] : 1);
		}
		const refined = fitSimilarity({ from, to, weights: trust });
		if (!refined) break;
		best = refined;
	}

	const inliers = new Uint8Array(count);
	let inlierCount = 0;
	let agreeing = 0;
	let total = 0;
	for (let i = 0; i < count; i++) {
		const weight = weights ? weights[i] : 1;
		total += weight;
		if (squaredError({ similarity: best, from, to, i }) >= limit) continue;
		inliers[i] = 1;
		inlierCount++;
		agreeing += weight;
	}
	return { similarity: best, inliers, inlierCount, share: total > 0 ? agreeing / total : 0 };
}

function squaredError({
	similarity: { a, b, tx, ty },
	from,
	to,
	i,
}: PointPairs & { similarity: Similarity; i: number }): number {
	const x = from[i * 2];
	const y = from[i * 2 + 1];
	return (a * x - b * y + tx - to[i * 2]) ** 2 + (b * x + a * y + ty - to[i * 2 + 1]) ** 2;
}
