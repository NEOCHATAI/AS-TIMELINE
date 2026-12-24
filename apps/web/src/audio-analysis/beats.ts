// Onsets, tempo and beats. The beat tracker follows Daniel Ellis, "Beat
// Tracking by Dynamic Programming" (2007).

import { forEachSpectrum } from "./spectrum";
import { round, toMono, type AudioSignal } from "./types";

const FRAMES_PER_SECOND = 100;
const BANDS = 36;
const MIN_BPM = 55;
const MAX_BPM = 210;
const TYPICAL_BPM = 120;
/** How strongly beats hold on to even spacing. */
const TIGHTNESS = 100;

export interface OnsetStrength {
	/** How strongly something starts at each frame, about 0 to 5 and up. */
	values: Float32Array;
	framesPerSecond: number;
}

export function onsetStrength(signal: AudioSignal): OnsetStrength {
	const { sampleRate } = signal;
	const samples = toMono(signal);
	const size = 2 ** Math.round(Math.log2(sampleRate * 0.0232));
	const hop = sampleRate / FRAMES_PER_SECOND;
	const lowest = 40;
	const highest = Math.min(16_000, sampleRate / 2);
	const edges = Array.from({ length: BANDS + 1 }, (_, i) =>
		Math.max(1, Math.round((lowest * (highest / lowest) ** (i / BANDS) * size) / sampleRate)),
	);
	const frames = Math.max(1, Math.ceil(samples.length / Math.round(hop)));
	const flux = new Float32Array(frames);
	let previous = new Float64Array(BANDS);
	let current = new Float64Array(BANDS);

	forEachSpectrum({
		samples,
		size,
		hop: Math.round(hop),
		visit: (magnitudes, frame) => {
			let rise = 0;
			for (let band = 0; band < BANDS; band++) {
				const to = Math.max(edges[band] + 1, edges[band + 1]);
				let sum = 0;
				for (let bin = edges[band]; bin < to; bin++) sum += magnitudes[bin];
				// Compressing the level lets quiet hits count, without noise taking over.
				current[band] = Math.log1p((1000 * sum) / (to - edges[band]));
				rise += Math.max(0, current[band] - previous[band]);
			}
			flux[frame] = frame === 0 ? 0 : rise / BANDS;
			[previous, current] = [current, previous];
		},
	});

	// Measure each frame against its neighbourhood, so swells don't read as hits.
	const reach = Math.round(FRAMES_PER_SECOND * 0.4);
	const values = new Float32Array(frames);
	let sum = 0;
	for (let i = 0; i < Math.min(frames, reach); i++) sum += flux[i];
	let deviation = 0;
	for (let i = 0; i < frames; i++) {
		if (i + reach < frames) sum += flux[i + reach];
		if (i - reach - 1 >= 0) sum -= flux[i - reach - 1];
		const count = Math.min(frames - 1, i + reach) - Math.max(0, i - reach) + 1;
		values[i] = Math.max(0, flux[i] - sum / count);
		deviation += values[i] ** 2;
	}
	const scale = Math.sqrt(deviation / frames) || 1;
	return {
		values: values.map((value) => value / scale),
		framesPerSecond: sampleRate / Math.round(hop),
	};
}

/** Times of clear hits, in seconds. */
export function findOnsets({ values, framesPerSecond }: OnsetStrength, threshold = 1.5): number[] {
	const onsets: number[] = [];
	for (let i = 1; i < values.length - 1; i++) {
		const isPeak = values[i] >= values[i - 1] && values[i] > values[i + 1];
		if (!isPeak || values[i] < threshold) continue;
		const time = refinePeak(values, i) / framesPerSecond;
		if (onsets.length === 0 || time - onsets[onsets.length - 1] > 0.05) onsets.push(time);
	}
	return onsets;
}

/** Position of a peak between frames, from the parabola through its neighbours. */
function refinePeak(values: ArrayLike<number>, index: number): number {
	const before = values[index - 1] ?? values[index];
	const after = values[index + 1] ?? values[index];
	const curve = before - 2 * values[index] + after;
	return curve >= 0 ? index : index + (0.5 * (before - after)) / curve;
}

export interface BeatGrid {
	/** Null when there is no steady pulse. */
	bpm: number | null;
	/** 0 to 1: how much of the rhythm repeats at this tempo. */
	confidence: number;
	/** Seconds. */
	beats: number[];
}

const NO_BEATS: BeatGrid = { bpm: null, confidence: 0, beats: [] };
const MIN_CONFIDENCE = 0.12;

export function detectBeats(signal: AudioSignal): BeatGrid {
	return trackBeats(onsetStrength(signal));
}

export function trackBeats({ values, framesPerSecond }: OnsetStrength): BeatGrid {
	const minLag = Math.floor((60 / MAX_BPM) * framesPerSecond);
	const maxLag = Math.ceil((60 / MIN_BPM) * framesPerSecond);
	if (values.length < maxLag * 3) return NO_BEATS;

	// Real tempos fall between frames; a little blur lets those hits line up too.
	const soft = blur(blur(values));
	const mean = soft.reduce((sum, value) => sum + value, 0) / soft.length;
	const correlate = (lag: number) => {
		let sum = 0;
		for (let i = lag; i < soft.length; i++) sum += (soft[i] - mean) * (soft[i - lag] - mean);
		return sum / (soft.length - lag);
	};
	const zero = correlate(0);
	if (zero <= 1e-9) return NO_BEATS;
	const correlation = Float64Array.from({ length: maxLag * 2 + 2 }, (_, lag) =>
		lag < minLag - 1 ? 0 : correlate(lag) / zero,
	);
	const near = (lag: number) =>
		Math.max(correlation[lag - 1] ?? 0, correlation[lag] ?? 0, correlation[lag + 1] ?? 0);

	let bestLag = 0;
	let bestScore = 0;
	for (let lag = minLag; lag <= maxLag; lag++) {
		const octaves = Math.log2((60 * framesPerSecond) / lag / TYPICAL_BPM);
		const prior = Math.exp(-0.5 * (octaves / 0.9) ** 2);
		const score = (correlation[lag] + 0.5 * near(lag * 2)) * prior;
		if (score > bestScore) {
			bestScore = score;
			bestLag = lag;
		}
	}
	if (bestLag === 0) return NO_BEATS;
	// Hits just as strong halfway between are beats too.
	const halfLag = Math.round(bestLag / 2);
	if (halfLag >= minLag && near(halfLag) > near(bestLag) * 0.9) bestLag = halfLag;
	const confidence = Math.min(1, Math.max(0, near(bestLag)));
	if (confidence < MIN_CONFIDENCE) return { ...NO_BEATS, confidence: round(confidence) };

	const beats = followBeats({ values: soft, period: refinePeak(correlation, bestLag) });
	if (beats.length < 4) return NO_BEATS;
	// The slope through all the beats is far more precise than one frame.
	const times = beats.map((beat) => refineBeat(values, beat) / framesPerSecond);
	const middle = (times.length - 1) / 2;
	const meanTime = times.reduce((sum, time) => sum + time, 0) / times.length;
	let top = 0;
	let bottom = 0;
	times.forEach((time, index) => {
		top += (index - middle) * (time - meanTime);
		bottom += (index - middle) ** 2;
	});
	return {
		bpm: round((60 * bottom) / top, 1),
		confidence: round(confidence),
		beats: times.map((time) => round(Math.max(0, time), 3)),
	};
}

function blur(values: Float32Array): Float32Array {
	return values.map(
		(value, i) => value * 0.5 + ((values[i - 1] ?? 0) + (values[i + 1] ?? 0)) * 0.25,
	);
}

/** Puts a beat on the hit it belongs to, if there is one within 30 ms. */
function refineBeat(values: Float32Array, frame: number): number {
	let best = frame;
	for (let i = Math.max(1, frame - 3); i <= Math.min(values.length - 2, frame + 3); i++) {
		if (values[i] > values[best]) best = i;
	}
	return values[best] > 0.5 ? refinePeak(values, best) : frame;
}

/** The chain of frames that is both on strong hits and evenly spaced. */
function followBeats({ values, period }: { values: Float32Array; period: number }): number[] {
	const count = values.length;
	const score = new Float64Array(count);
	const from = new Int32Array(count).fill(-1);
	const nearest = Math.round(period * 0.5);
	const farthest = Math.round(period * 2);
	const penalty = Float64Array.from({ length: farthest + 1 }, (_, distance) =>
		distance === 0 ? 0 : -TIGHTNESS * Math.log(distance / period) ** 2,
	);
	for (let i = 0; i < count; i++) {
		let best = 0;
		for (let distance = nearest; distance <= farthest && distance <= i; distance++) {
			const value = score[i - distance] + penalty[distance];
			if (value > best) {
				best = value;
				from[i] = i - distance;
			}
		}
		score[i] = values[i] + best;
	}
	let last = count - 1;
	for (let i = Math.max(0, count - farthest); i < count; i++) if (score[i] > score[last]) last = i;
	const beats: number[] = [];
	for (let i = last; i >= 0; i = from[i]) beats.push(i);
	beats.reverse();

	// The chain likes to start and end in silence; keep only the part with music.
	const strength = beats.map((beat) => Math.max(values[beat - 1] ?? 0, values[beat], values[beat + 1] ?? 0));
	const usual = strength.reduce((sum, value) => sum + value, 0) / Math.max(1, strength.length);
	const start = strength.findIndex((value) => value > usual * 0.3);
	const end = strength.findLastIndex((value) => value > usual * 0.3);
	return start < 0 ? [] : beats.slice(start, end + 1);
}
