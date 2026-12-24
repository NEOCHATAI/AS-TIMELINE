import { gainToDb } from "@/audio-fx/dsp/levels";
import type { AudioSignal, TimeRange } from "./types";

const WINDOW_SECONDS = 0.01;

export interface SilenceOptions {
	/** Quieter than this (dBFS, RMS) is silence. "auto" sits between room noise and speech. */
	thresholdDb?: number | "auto";
	/** Shorter pauses are left in. */
	minSeconds?: number;
	/** Kept on each side of the sound, so words aren't clipped. */
	paddingSeconds?: number;
}

export const DEFAULT_SILENCE = {
	thresholdDb: "auto",
	minSeconds: 0.5,
	paddingSeconds: 0.1,
} as const satisfies Required<SilenceOptions>;

/** RMS of every 10 ms, loudest channel. */
export function levelEnvelope({ channels, sampleRate }: AudioSignal): Float32Array {
	const step = Math.max(1, Math.round(sampleRate * WINDOW_SECONDS));
	const levels = new Float32Array(Math.ceil(channels[0].length / step));
	for (const samples of channels) {
		for (let index = 0; index < levels.length; index++) {
			const end = Math.min(samples.length, (index + 1) * step);
			let sum = 0;
			for (let i = index * step; i < end; i++) sum += samples[i] ** 2;
			levels[index] = Math.max(levels[index], Math.sqrt(sum / (end - index * step)));
		}
	}
	return levels;
}

/** A level that separates pauses from sound in this recording. */
export function autoThresholdDb(levels: Float32Array): number {
	const sorted = Float32Array.from(levels).sort();
	const at = (share: number) => gainToDb(sorted[Math.floor((sorted.length - 1) * share)] ?? 0);
	const quiet = at(0.08);
	const loud = at(0.92);
	// Nothing but one steady level: only true silence counts.
	if (loud - quiet < 12) return -60;
	return Math.min(-24, Math.max(-60, Math.max(quiet, -80) + (loud - Math.max(quiet, -80)) * 0.4));
}

/** Pauses in seconds, already shortened by the padding. */
export function findSilences(signal: AudioSignal, options: SilenceOptions = {}): TimeRange[] {
	const { thresholdDb, minSeconds, paddingSeconds } = { ...DEFAULT_SILENCE, ...options };
	const levels = levelEnvelope(signal);
	const threshold = 10 ** ((thresholdDb === "auto" ? autoThresholdDb(levels) : thresholdDb) / 20);
	const step = Math.max(1, Math.round(signal.sampleRate * WINDOW_SECONDS)) / signal.sampleRate;
	const total = signal.channels[0].length / signal.sampleRate;
	const ranges: TimeRange[] = [];
	let quietFrom: number | null = null;

	const close = (end: number) => {
		if (quietFrom === null) return;
		const start = quietFrom;
		quietFrom = null;
		if (end - start < minSeconds) return;
		// The very start and end of the recording have no word to protect.
		const range = {
			start: start === 0 ? 0 : start + paddingSeconds,
			end: end >= total ? total : end - paddingSeconds,
		};
		if (range.end - range.start > 0.02) ranges.push(range);
	};
	for (let index = 0; index < levels.length; index++) {
		if (levels[index] < threshold) quietFrom ??= index * step;
		else close(index * step);
	}
	close(total);
	return ranges;
}

/** Everything that is not in `ranges`, within 0..total. */
export function invertRanges(ranges: readonly TimeRange[], total: number): TimeRange[] {
	const kept: TimeRange[] = [];
	let at = 0;
	for (const { start, end } of ranges) {
		if (start > at) kept.push({ start: at, end: start });
		at = Math.max(at, end);
	}
	if (at < total) kept.push({ start: at, end: total });
	return kept;
}

/** Joins ranges closer together than `gap`. Expects them in order. */
export function mergeRanges(ranges: readonly TimeRange[], gap: number): TimeRange[] {
	const merged: TimeRange[] = [];
	for (const range of ranges) {
		const last = merged[merged.length - 1];
		if (last && range.start - last.end <= gap) last.end = Math.max(last.end, range.end);
		else merged.push({ ...range });
	}
	return merged;
}
