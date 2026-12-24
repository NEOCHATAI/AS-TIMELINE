// Everything the analysis worker can do. Kept apart from the worker so the same
// code runs where there are no workers, such as in tests.

import { type BeatGrid, detectBeats } from "./beats";
import { type AudioDescription, describeSignal } from "./describe";
import { type LoudnessReport, measureLoudness } from "./loudness";
import { findSilences, type SilenceOptions } from "./silence";
import { spectrogramPng } from "./spectrogram";
import { speechLikeness } from "./speech";
import type { AudioSignal, TimeRange } from "./types";
import { buildWaveform, type WaveformData } from "./waveform";

export interface AnalysisTasks {
	describe: { options: { offset?: number }; result: AudioDescription };
	loudness: { options: Record<string, never>; result: LoudnessReport };
	silences: { options: SilenceOptions; result: TimeRange[] };
	/** 0 to 1 for each second. */
	speech: { options: Record<string, never>; result: number[] };
	beats: { options: Record<string, never>; result: BeatGrid };
	waveform: { options: { points: number }; result: WaveformData };
	spectrogram: {
		options: { offset?: number; width?: number; height?: number };
		/** PNG file. */
		result: Uint8Array<ArrayBuffer>;
	};
}

export type AnalysisTask = keyof AnalysisTasks;

type Runner<TTask extends AnalysisTask> = (
	signal: AudioSignal,
	options: AnalysisTasks[TTask]["options"],
) => AnalysisTasks[TTask]["result"] | Promise<AnalysisTasks[TTask]["result"]>;

export const analysisTasks: { [TTask in AnalysisTask]: Runner<TTask> } = {
	describe: (signal, options) => describeSignal({ signal, ...options }),
	loudness: (signal) => measureLoudness(signal),
	silences: (signal, options) => findSilences(signal, options),
	speech: (signal) => speechLikeness(signal),
	beats: (signal) => detectBeats(signal),
	waveform: (signal, options) => buildWaveform({ signal, ...options }),
	spectrogram: (signal, options) => spectrogramPng({ signal, ...options }),
};
