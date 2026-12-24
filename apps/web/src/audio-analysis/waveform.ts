import type { AudioSignal } from "./types";

export interface WaveformData {
	/** Lowest, highest and RMS value of each slice, over all channels. */
	min: Float32Array;
	max: Float32Array;
	rms: Float32Array;
	secondsPerPoint: number;
}

export function buildWaveform({ signal, points }: { signal: AudioSignal; points: number }): WaveformData {
	const { channels, sampleRate } = signal;
	const length = channels[0].length;
	const count = Math.max(1, Math.min(points, length));
	const data: WaveformData = {
		min: new Float32Array(count),
		max: new Float32Array(count),
		rms: new Float32Array(count),
		secondsPerPoint: length / count / sampleRate,
	};
	for (let point = 0; point < count; point++) {
		const from = Math.floor((point * length) / count);
		const to = Math.max(from + 1, Math.floor(((point + 1) * length) / count));
		let low = Number.POSITIVE_INFINITY;
		let high = Number.NEGATIVE_INFINITY;
		let sum = 0;
		for (const samples of channels) {
			for (let i = from; i < to; i++) {
				const value = samples[i];
				if (value < low) low = value;
				if (value > high) high = value;
				sum += value * value;
			}
		}
		data.min[point] = low;
		data.max[point] = high;
		data.rms[point] = Math.sqrt(sum / ((to - from) * channels.length));
	}
	return data;
}
