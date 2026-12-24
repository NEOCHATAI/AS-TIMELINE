// Lines up two recordings of the same event, such as two cameras at one concert, by their sound.

import { Fft } from "@/audio-fx/dsp/fft";

export interface SoundOffset {
	/** Seconds to add to b's start so that it lines up with a. */
	offset: number;
	/** 0..1. Below about 0.4 they probably aren't recordings of the same thing. */
	confidence: number;
}

/** Loudness readings per second for the rough match. */
const RATE = 200;
/** Splits the sound in low, middle and high: a hum or a voice in one of them then can't drown the others. */
const SPLITS = [250, 2000];
/** Matching only a few seconds of overlap proves nothing. */
const LEAST_OVERLAP_SECONDS = 1.5;
const LEAST_OVERLAP_SHARE = 0.1;
/** How far off the rough match can be. */
const FINE_REACH_SECONDS = 0.03;
const FINE_PIECE_SECONDS = 1;
const FINE_PIECES = 10;

export function findOffset({
	a,
	b,
	sampleRate,
}: {
	a: Float32Array;
	b: Float32Array;
	sampleRate: number;
}): SoundOffset {
	const rough = matchLoudness({ a, b, sampleRate });
	if (!rough) return { offset: 0, confidence: 0 };
	const fine = matchWaveforms({ a, b, sampleRate, around: rough.offset });
	// Microphones far apart can hear the same event with unrelated waveforms; the rough match stands then.
	return fine === null ? rough : { offset: fine, confidence: Math.min(1, rough.confidence + 0.1) };
}

/** Sudden rises in loudness, `RATE` times a second, in each part of the sound. Mean 0, spread 1. */
function onsets({ samples, sampleRate }: { samples: Float32Array; sampleRate: number }): Float64Array[] {
	const hop = sampleRate / RATE;
	const count = Math.floor(samples.length / hop);
	const bands = [0, 1, 2].map(() => new Float64Array(count));
	const smoothing = SPLITS.map((frequency) => 1 - Math.exp((-2 * Math.PI * frequency) / sampleRate));
	let low = 0;
	let middle = 0;
	for (let i = 0; i < count; i++) {
		const from = Math.floor(i * hop);
		const to = Math.floor((i + 1) * hop);
		let lows = 0;
		let middles = 0;
		let highs = 0;
		for (let j = from; j < to; j++) {
			const sample = samples[j];
			low += smoothing[0] * (sample - low);
			middle += smoothing[1] * (sample - middle);
			lows += low * low;
			middles += (middle - low) ** 2;
			highs += (sample - middle) ** 2;
		}
		bands[0][i] = lows / (to - from);
		bands[1][i] = middles / (to - from);
		bands[2][i] = highs / (to - from);
	}
	return bands.map((energy) => {
		// Compared with the recording's own level, so a different gain changes nothing. The floor keeps
		// the hiss of near silence from counting as events.
		const mean = energy.reduce((sum, value) => sum + value, 0) / Math.max(1, count);
		const floor = Math.max(1e-12, mean * 0.02);
		const loudness = energy.map((value) => Math.log(value + floor));
		const rises = new Float64Array(count);
		for (let i = 0; i < count; i++) {
			const earlier = (loudness[Math.max(0, i - 1)] + loudness[Math.max(0, i - 2)] + loudness[Math.max(0, i - 3)]) / 3;
			rises[i] = Math.max(0, loudness[i] - earlier);
		}
		return standardised(rises);
	});
}

function standardised(values: Float64Array): Float64Array {
	const mean = values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
	const spread = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, values.length));
	// The loudest claps would otherwise decide everything.
	return values.map((value) => (spread > 1e-9 ? Math.min(4, (value - mean) / spread) : 0));
}

/** Correlation of `a` with `b` moved by every lag: the value for lag n sits at n, for -n at size - n. */
function correlate({ pairs, size }: { pairs: Array<{ a: Float64Array; b: Float64Array }>; size: number }): Float64Array {
	const fft = new Fft(size);
	const sumReal = new Float64Array(size);
	const sumImag = new Float64Array(size);
	for (const { a, b } of pairs) {
		const aReal = new Float64Array(size);
		const aImag = new Float64Array(size);
		const bReal = new Float64Array(size);
		const bImag = new Float64Array(size);
		aReal.set(a);
		bReal.set(b);
		fft.forward(aReal, aImag);
		fft.forward(bReal, bImag);
		for (let i = 0; i < size; i++) {
			sumReal[i] += aReal[i] * bReal[i] + aImag[i] * bImag[i];
			sumImag[i] += aImag[i] * bReal[i] - aReal[i] * bImag[i];
		}
	}
	fft.inverse(sumReal, sumImag);
	return sumReal;
}

const powerOfTwoFrom = (least: number) => 2 ** Math.ceil(Math.log2(Math.max(2, least)));

function matchLoudness({
	a,
	b,
	sampleRate,
}: {
	a: Float32Array;
	b: Float32Array;
	sampleRate: number;
}): SoundOffset | null {
	const bandsA = onsets({ samples: a, sampleRate });
	const bandsB = onsets({ samples: b, sampleRate });
	const countA = bandsA[0].length;
	const countB = bandsB[0].length;
	const shorter = Math.min(countA, countB);
	const leastOverlap = Math.min(shorter, Math.max(LEAST_OVERLAP_SECONDS * RATE, LEAST_OVERLAP_SHARE * shorter));
	if (shorter < 0.5 * RATE) return null;

	const size = powerOfTwoFrom(countA + countB);
	const sums = correlate({ pairs: bandsA.map((band, i) => ({ a: band, b: bandsB[i] })), size });
	// Unrelated sounds give sums that grow with the square root of the overlap, so dividing by that makes
	// long and short overlaps comparable: the score is how many times larger than chance the match is.
	const scoreAt = (lag: number) => {
		const overlap = Math.min(countA, lag + countB) - Math.max(0, lag);
		if (overlap < leastOverlap) return 0;
		return sums[lag < 0 ? lag + size : lag] / Math.sqrt(overlap * bandsA.length);
	};
	let best = 0;
	let bestScore = 0;
	let squares = 0;
	let lags = 0;
	for (let lag = 1 - countB; lag < countA; lag++) {
		const score = scoreAt(lag);
		if (score === 0) continue;
		squares += score * score;
		lags++;
		if (score > bestScore) {
			bestScore = score;
			best = lag;
		}
	}
	if (bestScore <= 0) return null;
	let rival = 0;
	for (let lag = 1 - countB; lag < countA; lag++) {
		if (Math.abs(lag - best) > 0.1 * RATE) rival = Math.max(rival, scoreAt(lag));
	}

	const chance = Math.sqrt(squares / Math.max(1, lags));
	// The highest of thousands of chance scores is still about 4 to 5 times the typical one. A steady beat
	// also matches one bar further on, which is what the comparison with the runner-up is for.
	const standsOut = Math.min(1, Math.max(0, (bestScore / chance - 5) / 7));
	const beatsRival = Math.min(1, Math.max(0, (bestScore / Math.max(1e-9, rival) - 1) / 0.6));
	const before = scoreAt(best - 1);
	const after = scoreAt(best + 1);
	return {
		offset: (best + peakShift({ before, peak: bestScore, after })) / RATE,
		confidence: 0.9 * Math.sqrt(standsOut * beatsRival),
	};
}

/** Where between its neighbours the top of a peak lies, from the parabola through all three. */
function peakShift({ before, peak, after }: { before: number; peak: number; after: number }): number {
	const bend = before - 2 * peak + after;
	return bend < 0 ? Math.min(0.5, Math.max(-0.5, (0.5 * (before - after)) / bend)) : 0;
}

/**
 * Compares the waveforms themselves close to a known offset, in the loudest pieces both recordings have.
 * Every frequency counts nearly the same, which gives one sharp peak even if the microphones sound
 * different. Null when no clear peak exists.
 */
function matchWaveforms({
	a,
	b,
	sampleRate,
	around,
}: {
	a: Float32Array;
	b: Float32Array;
	sampleRate: number;
	around: number;
}): number | null {
	const shift = Math.round(around * sampleRate);
	const from = Math.max(0, shift);
	const to = Math.min(a.length, shift + b.length);
	const length = Math.min(to - from, Math.round(FINE_PIECE_SECONDS * sampleRate));
	const reach = Math.round(FINE_REACH_SECONDS * sampleRate);
	if (length < reach * 4) return null;

	const energy = (samples: Float32Array, start: number) => {
		let sum = 0;
		for (let i = start; i < start + length; i += 7) sum += samples[i] * samples[i];
		return sum;
	};
	const pieces: Array<{ start: number; loudness: number }> = [];
	for (let start = from; start + length <= to; start += length) {
		pieces.push({ start, loudness: Math.sqrt(energy(a, start) * energy(b, start - shift)) });
	}
	pieces.sort((one, other) => other.loudness - one.loudness);

	const size = powerOfTwoFrom(length + reach);
	const fft = new Fft(size);
	const sumReal = new Float64Array(size);
	const sumImag = new Float64Array(size);
	const lowest = Math.ceil((80 * size) / sampleRate);
	const highest = Math.min(size / 2 - 1, Math.floor((8000 * size) / sampleRate));
	for (const { start } of pieces.slice(0, FINE_PIECES)) {
		const load = (samples: Float32Array, at: number) => {
			const real = new Float64Array(size);
			const imag = new Float64Array(size);
			for (let i = 0; i < length; i++) {
				real[i] = samples[at + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / length));
			}
			fft.forward(real, imag);
			return { real, imag };
		};
		const one = load(a, start);
		const other = load(b, start - shift);
		for (let i = lowest; i <= highest; i++) {
			const real = one.real[i] * other.real[i] + one.imag[i] * other.imag[i];
			const imag = one.imag[i] * other.real[i] - one.real[i] * other.imag[i];
			const evened = Math.hypot(real, imag) ** 0.8;
			if (evened < 1e-12) continue;
			sumReal[i] += real / evened;
			sumImag[i] += imag / evened;
		}
	}
	// Only half the spectrum was filled, so the size of the result is an envelope: one hump per match
	// instead of a ripple in which the wrong crest might be the highest.
	fft.inverse(sumReal, sumImag);
	const heightAt = (lag: number) => {
		const at = lag < 0 ? lag + size : lag;
		return Math.hypot(sumReal[at], sumImag[at]);
	};
	let best = 0;
	let total = 0;
	for (let lag = -reach; lag <= reach; lag++) {
		total += heightAt(lag);
		if (heightAt(lag) > heightAt(best)) best = lag;
	}
	const peak = heightAt(best);
	if (Math.abs(best) === reach || peak < (4 * total) / (2 * reach + 1)) return null;
	const refined = best + peakShift({ before: heightAt(best - 1), peak, after: heightAt(best + 1) });
	return (shift + refined) / sampleRate;
}
