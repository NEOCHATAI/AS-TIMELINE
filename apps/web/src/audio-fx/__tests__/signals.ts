// Synthetic sounds and simple measurements shared by the audio tests.

import type { ClipSound } from "../clip-processor";
import { audioFxParams, readAudioFx, readerForParams } from "../params";
import type { ParamValues } from "@/params";

export function sine({
	frequency,
	seconds,
	sampleRate,
	gain = 1,
	start = 0,
}: {
	frequency: number;
	seconds: number;
	sampleRate: number;
	gain?: number;
	start?: number;
}): Float32Array {
	return Float32Array.from(
		{ length: Math.round(seconds * sampleRate) },
		(_, i) => gain * Math.sin(2 * Math.PI * frequency * (start + i / sampleRate)),
	);
}

/** Repeatable white noise from -gain to gain. */
export function noise({ length, gain = 1, seed = 1 }: { length: number; gain?: number; seed?: number }) {
	let state = seed >>> 0;
	return Float32Array.from({ length }, () => {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		return gain * (state / 2 ** 31 - 1);
	});
}

export function rms(samples: Float32Array, from = 0, to = samples.length): number {
	let sum = 0;
	for (let i = Math.round(from); i < Math.round(to); i++) sum += samples[i] ** 2;
	return Math.sqrt(sum / Math.max(1, to - from));
}

export const db = (gain: number) => 20 * Math.log10(gain);

/** Level of one frequency in a signal. */
export function toneLevel({
	samples,
	frequency,
	sampleRate,
	from = 0,
	to = samples.length,
}: {
	samples: Float32Array;
	frequency: number;
	sampleRate: number;
	from?: number;
	to?: number;
}): number {
	let re = 0;
	let im = 0;
	for (let i = from; i < to; i++) {
		const phase = (2 * Math.PI * frequency * i) / sampleRate;
		re += samples[i] * Math.cos(phase);
		im += samples[i] * Math.sin(phase);
	}
	return (2 * Math.hypot(re, im)) / (to - from);
}

/** Largest jump between neighbouring samples, which is what a click is. */
export function largestStep(samples: Float32Array, from = 1, to = samples.length): number {
	let largest = 0;
	for (let i = from; i < to; i++) largest = Math.max(largest, Math.abs(samples[i] - samples[i - 1]));
	return largest;
}

export function staticSound(params: ParamValues, gainAt: (time: number) => number = () => 1): ClipSound {
	const known = new Set(audioFxParams.map(({ key }) => key));
	for (const key of Object.keys(params)) {
		if (!known.has(key)) throw new Error(`No audio setting ${key}`);
	}
	const fx = readAudioFx(readerForParams(params));
	return { fxAt: () => fx, gainAt, isStatic: true, peak: fx };
}
