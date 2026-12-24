import { detectBeats } from "./beats";
import { measureLoudness } from "./loudness";
import { findSilences, mergeRanges } from "./silence";
import { type BandLevel, measureBands } from "./spectrum";
import { speechLikeness } from "./speech";
import { round, signalSeconds, type AudioSignal, type TimeRange } from "./types";

const MAX_LOUDNESS_POINTS = 120;
const MAX_BEATS = 400;
const SPEECH_SCORE = 0.5;

/** What a mix sounds like, in numbers small enough to read. All times are timeline seconds. */
export interface AudioDescription {
	start: number;
	end: number;
	duration: number;
	loudness: {
		/** LUFS; null when there is only silence. */
		integrated: number | null;
		range: number;
		truePeakDb: number;
		samplePeakDb: number;
		/** Short-term LUFS every `stepSeconds`, starting at `start`. */
		curve: { stepSeconds: number; values: number[] };
	};
	silences: TimeRange[];
	tempo: { bpm: number | null; confidence: number };
	beats: number[];
	/** Set when the list of beats was cut short. */
	totalBeats?: number;
	bands: BandLevel[];
	speech: {
		/** 0 to 1 for each second. */
		perSecond: number[];
		ranges: TimeRange[];
	};
}

export function describeSignal({
	signal,
	offset = 0,
}: {
	signal: AudioSignal;
	offset?: number;
}): AudioDescription {
	const duration = signalSeconds(signal);
	const loudness = measureLoudness(signal);
	const grid = detectBeats(signal);
	const perSecond = speechLikeness(signal);
	const shift = ({ start, end }: TimeRange) => ({
		start: round(start + offset),
		end: round(end + offset),
	});
	const talking = perSecond.flatMap((score, second) =>
		score >= SPEECH_SCORE ? [{ start: second, end: Math.min(duration, second + 1) }] : [],
	);
	const stride = Math.max(5, Math.ceil(loudness.shortTerm.length / MAX_LOUDNESS_POINTS));

	return {
		start: round(offset, 3),
		end: round(offset + duration, 3),
		duration: round(duration, 3),
		loudness: {
			integrated: loudness.integrated === null ? null : round(loudness.integrated, 1),
			range: round(loudness.range, 1),
			truePeakDb: round(loudness.truePeak, 1),
			samplePeakDb: round(loudness.samplePeak, 1),
			curve: {
				stepSeconds: round(stride * loudness.stepSeconds, 1),
				values: Array.from(loudness.shortTerm)
					.filter((_, index) => index % stride === 0)
					.map((value) => round(value, 1)),
			},
		},
		silences: findSilences(signal, { minSeconds: 0.3, paddingSeconds: 0 }).map(shift),
		tempo: { bpm: grid.bpm, confidence: grid.confidence },
		beats: grid.beats.slice(0, MAX_BEATS).map((beat) => round(beat + offset, 3)),
		...(grid.beats.length > MAX_BEATS ? { totalBeats: grid.beats.length } : {}),
		bands: measureBands(signal).filter(({ share }) => share >= 1),
		speech: { perSecond, ranges: mergeRanges(talking, 1).map(shift) },
	};
}
