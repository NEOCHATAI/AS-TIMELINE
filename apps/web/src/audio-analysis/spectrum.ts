import { Fft, hannWindow } from "@/audio-fx/dsp/fft";
import { round, toMono, type AudioSignal } from "./types";

/**
 * Magnitudes of overlapping frames centred every `hop` samples. Two frames go
 * through each complex transform, which halves the work.
 */
export function forEachSpectrum({
	samples,
	size,
	hop,
	visit,
}: {
	samples: Float32Array;
	size: number;
	hop: number;
	visit: (magnitudes: Float64Array, frame: number) => void;
}): number {
	const fft = new Fft(size);
	const window = hannWindow(size);
	const scale = 2 / window.reduce((sum, value) => sum + value, 0);
	const real = new Float64Array(size);
	const imag = new Float64Array(size);
	const first = new Float64Array(size / 2 + 1);
	const second = new Float64Array(size / 2 + 1);
	const frames = Math.max(1, Math.ceil(samples.length / hop));
	const load = (target: Float64Array, frame: number) => {
		const from = frame * hop - size / 2;
		for (let i = 0; i < size; i++) target[i] = (samples[from + i] ?? 0) * window[i];
	};
	for (let frame = 0; frame < frames; frame += 2) {
		load(real, frame);
		load(imag, frame + 1);
		fft.forward(real, imag);
		for (let bin = 0; bin <= size / 2; bin++) {
			const mirror = (size - bin) % size;
			first[bin] = (Math.hypot(real[bin] + real[mirror], imag[bin] - imag[mirror]) / 2) * scale;
			second[bin] = (Math.hypot(imag[bin] + imag[mirror], real[mirror] - real[bin]) / 2) * scale;
		}
		visit(first, frame);
		if (frame + 1 < frames) visit(second, frame + 1);
	}
	return frames;
}

export const FREQUENCY_BANDS = [
	{ name: "sub", from: 20, to: 60 },
	{ name: "bass", from: 60, to: 250 },
	{ name: "low mid", from: 250, to: 500 },
	{ name: "mid", from: 500, to: 2000 },
	{ name: "high mid", from: 2000, to: 4000 },
	{ name: "presence", from: 4000, to: 6000 },
	{ name: "air", from: 6000, to: 20_000 },
] as const;

export interface BandLevel {
	band: (typeof FREQUENCY_BANDS)[number]["name"];
	fromHz: number;
	toHz: number;
	/** Percent of the total energy. */
	share: number;
}

/** Where the energy sits, strongest band first. */
export function measureBands(signal: AudioSignal): BandLevel[] {
	const size = 4096;
	const totals = FREQUENCY_BANDS.map(() => 0);
	const binHz = signal.sampleRate / size;
	const samples = toMono(signal);
	// A couple of thousand looks describe any length of audio.
	const hop = Math.max(size / 2, Math.floor(samples.length / 2000));
	forEachSpectrum({
		samples,
		size,
		hop,
		visit: (magnitudes) => {
			FREQUENCY_BANDS.forEach(({ from, to }, index) => {
				const last = Math.min(magnitudes.length - 1, Math.ceil(to / binHz) - 1);
				for (let bin = Math.ceil(from / binHz); bin <= last; bin++) {
					totals[index] += magnitudes[bin] ** 2;
				}
			});
		},
	});
	const sum = totals.reduce((total, value) => total + value, 0);
	return FREQUENCY_BANDS.map(({ name, from, to }, index) => ({
		band: name,
		fromHz: from,
		toHz: to,
		share: sum > 0 ? round((totals[index] / sum) * 100, 1) : 0,
	})).sort((a, b) => b.share - a.share);
}
