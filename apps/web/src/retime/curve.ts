// Speed that changes along a clip. A curve is a list of points on the footage,
// each with a speed; between two points the speed eases from one to the other.
//
// Points belong to the footage, not to the clip's own clock. Splitting and
// trimming only move where the clip starts, so a ramp never changes shape.
//
// Within a segment the speed follows smoothstep over clip time, which has an
// exact integral. Picture, sound and thumbnails all read the same formula and
// can't drift apart.

import { clampRetimeRate, MAX_CURVE_RATE, MIN_CURVE_RATE } from "./rate";

export interface SpeedPoint {
	/** Ticks of footage after the clip's first frame. Negative once that part is trimmed off. */
	at: number;
	rate: number;
}

export const MAX_SPEED_POINTS = 24;

interface Prepared {
	at: number[];
	rate: number[];
	/** Clip time of each point. */
	time: number[];
}

const prepared = new WeakMap<readonly SpeedPoint[], Prepared>();

/** Share of a segment's footage (over its clip time) that has played at `u`. */
const played = (from: number, to: number, u: number) => from * u + (to - from) * (u * u * u - (u * u * u * u) / 2);

/** Finds `u` for an amount of footage. The speed is never 0, so there is one answer. */
function unplay(from: number, to: number, amount: number): number {
	let low = 0;
	let high = 1;
	let u = Math.min(1, Math.max(0, amount / ((from + to) / 2)));
	for (let step = 0; step < 40; step++) {
		const error = played(from, to, u) - amount;
		if (Math.abs(error) < 1e-13) break;
		if (error > 0) high = u;
		else low = u;
		const slope = from + (to - from) * u * u * (3 - 2 * u);
		const next = u - error / slope;
		u = next > low && next < high ? next : (low + high) / 2;
	}
	return u;
}

function prepare(points: readonly SpeedPoint[]): Prepared {
	const known = prepared.get(points);
	if (known) return known;
	const at = points.map((point) => point.at);
	const rate = points.map((point) => point.rate);
	const time = [0];
	for (let i = 1; i < at.length; i++) time.push(time[i - 1] + (2 * (at[i] - at[i - 1])) / (rate[i - 1] + rate[i]));
	const result = { at, rate, time };
	// The clip starts where its first frame is, whatever the first point says.
	const start = clipTime(result, 0);
	result.time = time.map((value) => value - start);
	prepared.set(points, result);
	return result;
}

function clipTime({ at, rate, time }: Prepared, source: number): number {
	const last = at.length - 1;
	if (source <= at[0]) return time[0] + (source - at[0]) / rate[0];
	if (source >= at[last]) return time[last] + (source - at[last]) / rate[last];
	let i = 0;
	while (source > at[i + 1]) i++;
	const length = time[i + 1] - time[i];
	return time[i] + length * unplay(rate[i], rate[i + 1], (source - at[i]) / length);
}

function segmentAt({ time }: Prepared, clip: number): number {
	let i = 0;
	while (i < time.length - 2 && clip > time[i + 1]) i++;
	return i;
}

/** Footage played after `clip` ticks. Works before the clip's start as well. */
export function curveSourceTime({ points, clip }: { points: readonly SpeedPoint[]; clip: number }): number {
	const curve = prepare(points);
	const { at, rate, time } = curve;
	const last = at.length - 1;
	if (clip <= time[0]) return at[0] + (clip - time[0]) * rate[0];
	if (clip >= time[last]) return at[last] + (clip - time[last]) * rate[last];
	const i = segmentAt(curve, clip);
	const length = time[i + 1] - time[i];
	return at[i] + length * played(rate[i], rate[i + 1], (clip - time[i]) / length);
}

/** The other way round: when a moment of the footage is on screen. */
export function curveClipTime({ points, source }: { points: readonly SpeedPoint[]; source: number }): number {
	return clipTime(prepare(points), source);
}

export function curveRateAt({ points, clip }: { points: readonly SpeedPoint[]; clip: number }): number {
	const curve = prepare(points);
	const { rate, time } = curve;
	const last = rate.length - 1;
	if (clip <= time[0]) return rate[0];
	if (clip >= time[last]) return rate[last];
	const i = segmentAt(curve, clip);
	const u = (clip - time[i]) / (time[i + 1] - time[i]);
	return rate[i] + (rate[i + 1] - rate[i]) * u * u * (3 - 2 * u);
}

/** Moves the clip's start `by` ticks into the footage. The curve stays on its frames. */
export function shiftCurve({ points, by }: { points: readonly SpeedPoint[]; by: number }): SpeedPoint[] {
	return points.map(({ at, rate }) => ({ at: at - by, rate }));
}

/** In order, at most one point per place, speeds within limits. Undefined when it isn't a curve. */
export function cleanCurve(points: readonly SpeedPoint[] | undefined): SpeedPoint[] | undefined {
	if (!points) return undefined;
	const sorted = points
		.filter(({ at, rate }) => Number.isFinite(at) && Number.isFinite(rate) && rate > 0)
		.map(({ at, rate }) => ({
			at: Math.round(at),
			rate: Math.min(MAX_CURVE_RATE, Math.max(MIN_CURVE_RATE, clampRetimeRate({ rate }))),
		}))
		.sort((a, b) => a.at - b.at)
		.filter((point, index, all) => index === 0 || point.at > all[index - 1].at)
		.slice(0, MAX_SPEED_POINTS);
	return sorted.length >= 2 ? sorted : undefined;
}
