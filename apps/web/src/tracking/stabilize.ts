// Turns a shaky camera path into a steady one, and says how to draw each frame to get it.

import type { CameraPath } from "./camera-path";
import { compose, degreesOf, invert, scaleOf, type Similarity, similarityFrom } from "./similarity";
import {
	type Correction,
	packCorrections,
	type Stabilization,
	type TimedCorrection,
	unpackCorrections,
} from "./stabilization-data";

export { analyzeCamera } from "./camera-path";
export type { CameraPath } from "./camera-path";
export type { Correction, Stabilization } from "./stabilization-data";

/** Spread of the gaussian, in seconds, at smoothness 0 and 1. */
const LEAST_SPREAD = 0.3;
const MOST_SPREAD = 2;
const WINDOW = 3;
/** Room for rounding and for the in-between moments, so an edge never peeks out. */
const ZOOM_MARGIN = 1.001;
/** When a stretch needs more zoom than allowed, its smoothing is weakened by this much per round. */
const WEAKEN = 0.8;
const WEAKEN_ROUNDS = 14;
/** Changes in strength are spread over this long, so they can't be seen. */
const EASE_SECONDS = 0.6;

/**
 * Finds the correction for every frame. "smooth" keeps the intended movement and removes the shake; "lock"
 * holds the picture still, as on a tripod, and falls back to the strongest smoothing where the camera
 * travels too far for that. One constant zoom hides the edges. It never exceeds `maxZoom`: stretches that
 * would need more are corrected less.
 */
export function solveStabilization({
	path,
	smoothness,
	mode,
	maxZoom = 1.35,
}: {
	path: CameraPath;
	smoothness: number;
	mode: "smooth" | "lock";
	maxZoom?: number;
}): Stabilization {
	const size = { width: path.width, height: path.height };
	const limit = Math.max(1, maxZoom / ZOOM_MARGIN);
	const amount = Math.min(1, Math.max(0, smoothness));
	const spread = LEAST_SPREAD * (MOST_SPREAD / LEAST_SPREAD) ** amount;

	const shots = splitShots(path).map((shot) => {
		const held = mode === "lock" ? holdStill(shot) : null;
		if (held && neededZoom({ corrections: held, size }) <= limit) return { corrections: held, isLimited: false };
		const smoothed = smoothShot({ shot, spread: mode === "lock" ? MOST_SPREAD : spread, size, limit });
		return held ? { ...smoothed, isLimited: true } : smoothed;
	});

	const corrections = shots.flatMap((shot) => shot.corrections);
	const needed = neededZoom({ corrections, size });
	// Nothing to correct, nothing to hide: leave the picture alone.
	const zoom = needed > 1.0001 ? Math.min(maxZoom, needed * ZOOM_MARGIN) : 1;
	const timed: TimedCorrection[] = corrections.map((correction, index) => ({
		time: path.steps[index].time,
		dx: (zoom * correction.tx) / Math.max(1, size.width),
		dy: (zoom * correction.ty) / Math.max(1, size.height),
		rotation: degreesOf(correction),
		scale: zoom * scaleOf(correction),
	}));
	return packCorrections({ corrections: timed, zoom, isLimited: shots.some((shot) => shot.isLimited) });
}

const unpacked = new WeakMap<Stabilization, TimedCorrection[]>();

/**
 * How to draw the source frame shown at `time` (source seconds): a point p, in pixels from the middle of
 * the picture, goes to `scale * R(rotation) * p + (dx * width, dy * height)`, with rotation in degrees
 * clockwise. Between frames it blends; outside the range the nearest frame's correction holds.
 */
export function correctionAt({ stabilization, time }: { stabilization: Stabilization; time: number }): Correction {
	let frames = unpacked.get(stabilization);
	if (!frames) {
		frames = unpackCorrections(stabilization);
		unpacked.set(stabilization, frames);
	}
	if (frames.length === 0) return { dx: 0, dy: 0, rotation: 0, scale: 1 };

	// The last frame that starts at or before `time`.
	let low = 0;
	let high = frames.length - 1;
	while (low < high) {
		const middle = (low + high + 1) >> 1;
		if (frames[middle].time <= time) low = middle;
		else high = middle - 1;
	}
	const one = frames[low];
	const next = frames[Math.min(low + 1, frames.length - 1)];
	const gap = next.time - one.time;
	const share = gap > 0 ? Math.min(1, Math.max(0, (time - one.time) / gap)) : 0;
	const blend = (key: keyof Correction) => one[key] + (next[key] - one[key]) * share;
	return { dx: blend("dx"), dy: blend("dy"), rotation: blend("rotation"), scale: blend("scale") };
}

/** Where the content of a shot's first frame has got to in each later frame, about the picture's middle. */
interface Shot {
	times: number[];
	positions: Similarity[];
}

function splitShots(path: CameraPath): Shot[] {
	const shots: Shot[] = [];
	for (const [index, step] of path.steps.entries()) {
		const shot = shots[shots.length - 1];
		if (index === 0 || step.isCut || !shot) {
			shots.push({ times: [step.time], positions: [{ a: 1, b: 0, tx: 0, ty: 0 }] });
			continue;
		}
		const movement = similarityFrom({ scale: step.scale, degrees: step.rotation, tx: step.dx, ty: step.dy });
		shot.times.push(step.time);
		shot.positions.push(compose({ first: shot.positions[shot.positions.length - 1], second: movement }));
	}
	return shots;
}

/** Brings every frame to one position, halfway between the extremes so the least zoom is needed. */
function holdStill({ positions }: Shot): Similarity[] {
	const reference = invert(positions[positions.length >> 1]);
	const relative = positions.map((position) => compose({ first: reference, second: position }));
	const halfway = (value: (position: Similarity) => number) => {
		let least = Number.POSITIVE_INFINITY;
		let most = Number.NEGATIVE_INFINITY;
		for (const position of relative) {
			least = Math.min(least, value(position));
			most = Math.max(most, value(position));
		}
		return (least + most) / 2;
	};
	const target = similarityFrom({
		scale: Math.exp(halfway((position) => Math.log(scaleOf(position)))),
		degrees: halfway(degreesOf),
		tx: halfway((position) => position.tx),
		ty: halfway((position) => position.ty),
	});
	return relative.map((position) => compose({ first: invert(position), second: target }));
}

/** Smooths a shot as far as the zoom limit allows, weakening it only around the stretches that need it. */
function smoothShot({
	shot,
	spread,
	size,
	limit,
}: {
	shot: Shot;
	spread: number;
	size: { width: number; height: number };
	limit: number;
}): { corrections: Similarity[]; isLimited: boolean } {
	const smoother = createSmoother({ shot, spread });
	const count = shot.times.length;
	const wanted = new Float64Array(count).fill(spread);
	let spreads: Float64Array = Float64Array.from(wanted);
	let corrections = shot.positions.map((_, index) => smoother(index, spreads[index]));
	let isLimited = false;
	for (let round = 0; round < WEAKEN_ROUNDS; round++) {
		let isOver = false;
		for (let i = 0; i < count; i++) {
			if (zoomFor({ correction: corrections[i], size }) <= limit) continue;
			wanted[i] = Math.min(wanted[i], spreads[i]) * WEAKEN;
			isOver = true;
		}
		if (!isOver) return { corrections, isLimited };
		isLimited = true;
		const eased = easedFloor({ values: wanted, times: shot.times });
		const before = spreads;
		const kept = corrections;
		corrections = kept.map((correction, i) =>
			eased[i] === before[i] ? correction : smoother(i, eased[i]),
		);
		spreads = eased;
	}

	// Still too much (a violent jolt): scale those corrections down to what fits.
	const strength = Float64Array.from(corrections, (correction) => strengthThatFits({ correction, size, limit }));
	const eased = easedFloor({ values: strength, times: shot.times });
	return { corrections: corrections.map((correction, i) => weaken(correction, eased[i])), isLimited };
}

/**
 * Returns a function giving the correction for one frame: the gaussian average of the positions around it,
 * as seen from that frame. Averaging whole transforms (not angles and shifts apart) keeps long pans with
 * some roll correct. Beyond both ends the path carries on mirrored, which lets a steady pan run through
 * instead of being held back at the start and the end.
 */
function createSmoother({ shot: { times, positions }, spread }: { shot: Shot; spread: number }) {
	const count = times.length;
	const last = count - 1;
	const length = Math.max(1e-6, times[last] - times[0]);
	const step = count > 1 ? length / last : 1;
	const pad = count > 1 ? Math.ceil((WINDOW * spread) / step) + 2 : 0;
	const total = count + pad * 2;
	const columns = {
		time: new Float64Array(total),
		a: new Float64Array(total),
		b: new Float64Array(total),
		tx: new Float64Array(total),
		ty: new Float64Array(total),
		size: new Float64Array(total),
	};
	for (let i = 0; i < count; i++) {
		const at = i + pad;
		columns.time[at] = times[i];
		columns.a[at] = positions[i].a;
		columns.b[at] = positions[i].b;
		columns.tx[at] = positions[i].tx;
		columns.ty[at] = positions[i].ty;
		columns.size[at] = Math.log(scaleOf(positions[i]));
	}
	for (const values of Object.values(columns)) {
		// Outwards one by one, so a window longer than the clip reads what was already filled in.
		for (let i = 1; i <= pad; i++) {
			values[pad + last + i] = 2 * values[pad + last] - values[pad + last - i];
			values[pad - i] = 2 * values[pad] - values[pad + i];
		}
	}
	const { time, a, b, tx, ty, size } = columns;

	return (index: number, width: number): Similarity => {
		const centre = index + pad;
		const reach = Math.min(pad, Math.ceil((WINDOW * width) / step));
		const falloff = -1 / (2 * Math.max(1e-9, width * width));
		let weights = 0;
		let sa = 0;
		let sb = 0;
		let sx = 0;
		let sy = 0;
		let sizes = 0;
		for (let i = centre - reach; i <= centre + reach; i++) {
			const weight = Math.exp((time[i] - time[centre]) ** 2 * falloff);
			weights += weight;
			sa += weight * a[i];
			sb += weight * b[i];
			sx += weight * tx[i];
			sy += weight * ty[i];
			sizes += weight * size[i];
		}
		const average = { a: sa / weights, b: sb / weights, tx: sx / weights, ty: sy / weights };
		const correction = compose({ first: invert(positions[index]), second: average });
		// Averaging different angles shrinks the result a little; give it back its proper size.
		const grow = Math.exp(sizes / weights - size[centre]) / scaleOf(correction);
		return { ...correction, a: correction.a * grow, b: correction.b * grow };
	};
}

/**
 * A smooth curve that never rises above `values`: each point takes the lowest value nearby, and those are
 * then averaged over the same distance, so every average is made of numbers no higher than the original.
 */
function easedFloor({ values, times }: { values: Float64Array; times: number[] }): Float64Array {
	const count = values.length;
	const step = count > 1 ? (times[count - 1] - times[0]) / (count - 1) : 1;
	const reach = Math.max(1, Math.round(EASE_SECONDS / Math.max(1e-6, step)));
	const lowest = new Float64Array(count);
	for (let i = 0; i < count; i++) {
		let least = values[i];
		for (let j = Math.max(0, i - reach); j <= Math.min(count - 1, i + reach); j++) {
			if (values[j] < least) least = values[j];
		}
		lowest[i] = least;
	}
	const eased = new Float64Array(count);
	for (let i = 0; i < count; i++) {
		let sum = 0;
		let weights = 0;
		for (let j = Math.max(0, i - reach); j <= Math.min(count - 1, i + reach); j++) {
			const weight = 0.5 + 0.5 * Math.cos((Math.PI * (j - i)) / (reach + 1));
			sum += weight * lowest[j];
			weights += weight;
		}
		eased[i] = Math.min(values[i], sum / weights);
	}
	return eased;
}

function neededZoom({
	corrections,
	size,
}: {
	corrections: Similarity[];
	size: { width: number; height: number };
}): number {
	return corrections.reduce((most, correction) => Math.max(most, zoomFor({ correction, size })), 1);
}

/**
 * The smallest enlargement (about the middle) at which a corrected frame still covers the whole picture:
 * each corner of the picture must land inside the frame when traced back through the correction.
 */
function zoomFor({
	correction,
	size,
}: {
	correction: Similarity;
	size: { width: number; height: number };
}): number {
	const back = invert(correction);
	const halfWidth = size.width / 2;
	const halfHeight = size.height / 2;
	// 1 / zoom; every edge a corner could cross puts a ceiling on it.
	let ceiling = 1;
	for (const x of [-halfWidth, halfWidth]) {
		for (const y of [-halfHeight, halfHeight]) {
			const alongX = back.a * x - back.b * y;
			const alongY = back.b * x + back.a * y;
			ceiling = Math.min(ceiling, room(alongX, back.tx, halfWidth), room(alongY, back.ty, halfHeight));
		}
	}
	return ceiling > 1e-3 ? 1 / ceiling : 1000;
}

/** The largest u with `u * along + offset` within plus or minus `half`. */
function room(along: number, offset: number, half: number): number {
	if (Math.abs(along) < 1e-9) return Math.abs(offset) <= half ? 1 : 0;
	return Math.max(0, (along > 0 ? half - offset : half + offset) / Math.abs(along));
}

/** Part of a correction: 0 does nothing, 1 is all of it. */
function weaken(correction: Similarity, strength: number): Similarity {
	if (strength >= 1) return correction;
	return similarityFrom({
		scale: scaleOf(correction) ** strength,
		degrees: degreesOf(correction) * strength,
		tx: correction.tx * strength,
		ty: correction.ty * strength,
	});
}

function strengthThatFits({
	correction,
	size,
	limit,
}: {
	correction: Similarity;
	size: { width: number; height: number };
	limit: number;
}): number {
	if (zoomFor({ correction, size }) <= limit) return 1;
	let fits = 0;
	let fails = 1;
	for (let i = 0; i < 20; i++) {
		const middle = (fits + fails) / 2;
		if (zoomFor({ correction: weaken(correction, middle), size }) <= limit) fits = middle;
		else fails = middle;
	}
	return fits;
}
