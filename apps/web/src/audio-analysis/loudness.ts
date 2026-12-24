// Loudness as broadcasters and streaming sites measure it: ITU-R BS.1770-4
// integrated loudness and true peak, EBU Tech 3342 loudness range.

import { gainToDb } from "@/audio-fx/dsp/levels";
import type { AudioSignal } from "./types";

const OFFSET = -0.691;
const ABSOLUTE_GATE = -70;
const RELATIVE_GATE = -10;
const RANGE_GATE = -20;
const STEP_SECONDS = 0.1;
const MOMENTARY_STEPS = 4;
const SHORT_TERM_STEPS = 30;

/** What silence reads as. */
export const LOUDNESS_FLOOR = -70;

export interface LoudnessReport {
	/** LUFS over the whole signal, or null when it is all silence. */
	integrated: number | null;
	/** Loudness range in LU. */
	range: number;
	/** LUFS over the last 3 s, one value per 100 ms. */
	shortTerm: Float32Array;
	/** LUFS over the last 0.4 s, one value per 100 ms. */
	momentary: Float32Array;
	stepSeconds: number;
	/** Highest level between samples, in dBTP. */
	truePeak: number;
	/** Highest sample, in dBFS. */
	samplePeak: number;
}

interface Section {
	b: [number, number, number];
	a: [number, number];
}

/** The K-weighting filter pair for any sample rate. */
export function kWeighting(sampleRate: number): [Section, Section] {
	const shelfK = Math.tan((Math.PI * 1681.974450955533) / sampleRate);
	const shelfQ = 0.7071752369554196;
	const high = 10 ** (3.999843853973347 / 20);
	const band = high ** 0.4996667741545416;
	const shelfA0 = 1 + shelfK / shelfQ + shelfK * shelfK;
	const passK = Math.tan((Math.PI * 38.13547087602444) / sampleRate);
	const passQ = 0.5003270373238773;
	const passA0 = 1 + passK / passQ + passK * passK;
	return [
		{
			b: [
				(high + (band * shelfK) / shelfQ + shelfK * shelfK) / shelfA0,
				(2 * (shelfK * shelfK - high)) / shelfA0,
				(high - (band * shelfK) / shelfQ + shelfK * shelfK) / shelfA0,
			],
			a: [
				(2 * (shelfK * shelfK - 1)) / shelfA0,
				(1 - shelfK / shelfQ + shelfK * shelfK) / shelfA0,
			],
		},
		{
			b: [1, -2, 1],
			a: [(2 * (passK * passK - 1)) / passA0, (1 - passK / passQ + passK * passK) / passA0],
		},
	];
}

export function energyToLoudness(energy: number): number {
	return energy <= 0 ? LOUDNESS_FLOOR : Math.max(LOUDNESS_FLOOR, OFFSET + 10 * Math.log10(energy));
}

const loudnessToEnergy = (loudness: number) => 10 ** ((loudness - OFFSET) / 10);

function slidingEnergy(energies: ArrayLike<number>, steps: number): Float64Array {
	const out = new Float64Array(energies.length);
	let sum = 0;
	for (let i = 0; i < energies.length; i++) {
		sum += energies[i];
		if (i >= steps) sum -= energies[i - steps];
		out[i] = Math.max(0, sum) / Math.min(steps, i + 1);
	}
	return out;
}

/** Two-stage gated average of block energies. */
export function gatedLoudness(blocks: ArrayLike<number>): number | null {
	const mean = (gate: number) => {
		let sum = 0;
		let count = 0;
		for (let i = 0; i < blocks.length; i++) {
			if (blocks[i] <= gate) continue;
			sum += blocks[i];
			count++;
		}
		return count ? sum / count : null;
	};
	const absolute = loudnessToEnergy(ABSOLUTE_GATE);
	const first = mean(absolute);
	if (first === null) return null;
	const second = mean(Math.max(absolute, first * 10 ** (RELATIVE_GATE / 10)));
	return second === null ? null : energyToLoudness(second);
}

function loudnessRange(shortTerm: Float64Array): number {
	const absolute = loudnessToEnergy(ABSOLUTE_GATE);
	const audible = Array.from(shortTerm).filter((energy) => energy > absolute);
	if (audible.length < 2) return 0;
	const mean = audible.reduce((sum, energy) => sum + energy, 0) / audible.length;
	const gated = audible
		.filter((energy) => energy > mean * 10 ** (RANGE_GATE / 10))
		.map(energyToLoudness)
		.sort((a, b) => a - b);
	const at = (share: number) => gated[Math.round((gated.length - 1) * share)];
	return at(0.95) - at(0.1);
}

const OVERSAMPLE = 4;
const TAPS = 24;
const NEAR_PEAK = 0.6;

const interpolators = Array.from({ length: OVERSAMPLE - 1 }, (_, phase) => {
	const offset = (phase + 1) / OVERSAMPLE;
	const weights = Float64Array.from({ length: TAPS }, (_, tap) => {
		const x = tap - TAPS / 2 + 1 - offset;
		const window = 0.5 + 0.5 * Math.cos((2 * Math.PI * x) / TAPS);
		return x === 0 ? 1 : (Math.sin(Math.PI * x) / (Math.PI * x)) * window;
	});
	const sum = weights.reduce((total, weight) => total + weight, 0);
	return weights.map((weight) => weight / sum);
});

/** Highest level between a sample and the next one. */
function highestBetween(samples: Float32Array, index: number): number {
	const [early, middle, late] = interpolators;
	const first = index - TAPS / 2 + 1;
	let a = 0;
	let b = 0;
	let c = 0;
	for (let tap = 0; tap < TAPS; tap++) {
		const sample = samples[first + tap];
		a += early[tap] * sample;
		b += middle[tap] * sample;
		c += late[tap] * sample;
	}
	return Math.max(Math.abs(a), Math.abs(b), Math.abs(c));
}

/** One channel's K-weighting filters and the samples its next true-peak check needs. */
interface ChannelState {
	memory: Float64Array;
	context: Float32Array;
}

/** Measures sound that arrives in pieces of any length, without keeping it. */
export class LoudnessMeter {
	private readonly sections: [Section, Section];
	private readonly step: number;
	private readonly states: ChannelState[];
	private readonly energies: number[] = [];
	private stepEnergy = 0;
	private stepFill = 0;
	private samplePeak = 0;
	private truePeak = 0;

	constructor({ sampleRate, channels }: { sampleRate: number; channels: number }) {
		this.sections = kWeighting(sampleRate);
		this.step = Math.round(sampleRate * STEP_SECONDS);
		this.states = Array.from({ length: channels }, () => ({
			memory: new Float64Array(4),
			context: new Float32Array(TAPS),
		}));
	}

	push(channels: readonly Float32Array[]): void {
		channels.forEach((samples, index) => this.measurePeaks(samples, this.states[index]));
		const length = channels[0].length;
		for (let from = 0; from < length; ) {
			const to = Math.min(length, from + this.step - this.stepFill);
			channels.forEach((samples, index) => {
				this.stepEnergy += this.weightedEnergy(samples, this.states[index].memory, from, to);
			});
			this.stepFill += to - from;
			from = to;
			if (this.stepFill < this.step) continue;
			this.energies.push(this.stepEnergy / this.step);
			this.stepEnergy = 0;
			this.stepFill = 0;
		}
	}

	report(): LoudnessReport {
		const momentary = slidingEnergy(this.energies, MOMENTARY_STEPS);
		const shortTerm = slidingEnergy(this.energies, SHORT_TERM_STEPS);
		// Only full 400 ms blocks count, unless the sound is shorter than one.
		const blocks = momentary.subarray(
			Math.min(MOMENTARY_STEPS - 1, Math.max(0, momentary.length - 1)),
		);
		return {
			integrated: gatedLoudness(blocks),
			range: loudnessRange(shortTerm.subarray(Math.min(SHORT_TERM_STEPS - 1, shortTerm.length))),
			momentary: Float32Array.from(momentary, energyToLoudness),
			shortTerm: Float32Array.from(shortTerm, energyToLoudness),
			stepSeconds: STEP_SECONDS,
			truePeak: gainToDb(Math.max(this.truePeak, this.samplePeak)),
			samplePeak: gainToDb(this.samplePeak),
		};
	}

	private weightedEnergy(
		samples: Float32Array,
		memory: Float64Array,
		from: number,
		to: number,
	): number {
		const [shelf, pass] = this.sections;
		const [shelfB0, shelfB1, shelfB2] = shelf.b;
		const [shelfA1, shelfA2] = shelf.a;
		const [passA1, passA2] = pass.a;
		let s1 = memory[0];
		let s2 = memory[1];
		let p1 = memory[2];
		let p2 = memory[3];
		let sum = 0;
		for (let i = from; i < to; i++) {
			const input = samples[i];
			const shelved = shelfB0 * input + s1;
			s1 = shelfB1 * input - shelfA1 * shelved + s2;
			s2 = shelfB2 * input - shelfA2 * shelved;
			const output = shelved + p1;
			p1 = -2 * shelved - passA1 * output + p2;
			p2 = shelved - passA2 * output;
			sum += output * output;
		}
		memory[0] = s1;
		memory[1] = s2;
		memory[2] = p1;
		memory[3] = p2;
		return sum;
	}

	private measurePeaks(piece: Float32Array, state: ChannelState): void {
		const samples = new Float32Array(TAPS + piece.length);
		samples.set(state.context);
		samples.set(piece, TAPS);
		state.context = samples.slice(-TAPS);
		let samplePeak = this.samplePeak;
		for (let i = 0; i < piece.length; i++) {
			const value = Math.abs(piece[i]);
			if (value > samplePeak) samplePeak = value;
		}
		this.samplePeak = samplePeak;
		let peak = Math.max(this.truePeak, samplePeak);
		// Peaks between samples only matter next to samples that are already high.
		let near = peak * NEAR_PEAK;
		for (let i = TAPS / 2; i < samples.length - TAPS / 2; i++) {
			if (Math.abs(samples[i]) < near && Math.abs(samples[i + 1]) < near) continue;
			const between = highestBetween(samples, i);
			if (between <= peak) continue;
			peak = between;
			near = peak * NEAR_PEAK;
		}
		this.truePeak = peak;
	}
}

export function measureLoudness({ channels, sampleRate }: AudioSignal): LoudnessReport {
	const meter = new LoudnessMeter({ sampleRate, channels: channels.length });
	meter.push(channels);
	return meter.report();
}
