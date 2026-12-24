// How an AI agent hears the timeline: the actual sound, a picture of it, and a
// description in numbers. All of it comes from the same mix that is exported.

import { analyze } from "@/audio-analysis/analyze";
import type { AudioDescription } from "@/audio-analysis/describe";
import { encodeWav } from "@/audio-analysis/wav";
import { renderSignal, scenePlan, sceneSeconds } from "./engine/scene-audio";

/** Longer ranges are answered up to here, with `continuesAt` set. */
const MAX_DESCRIBE_SECONDS = 20 * 60;
const MAX_RENDER_SECONDS = 60 * 60;
const DESCRIBE_RATE = 24_000;
const MIN_SECONDS = 0.05;

export interface ListenRange {
	/** Timeline seconds. Leave out for the whole timeline. */
	start?: number;
	end?: number;
}

export interface SceneAudioDescription extends AudioDescription {
	/** Set when the range was too long for one answer: ask again from here. */
	continuesAt?: number;
}

function resolveRange({ start = 0, end }: ListenRange, maxSeconds: number) {
	const total = sceneSeconds();
	if (total <= 0) throw new Error("The timeline is empty, so there is nothing to hear.");
	const from = Math.max(0, start);
	const to = Math.min(total, end ?? total);
	if (to - from < MIN_SECONDS) {
		throw new Error(`Pick a range inside the timeline, which is ${total.toFixed(2)} s long.`);
	}
	return { start: from, end: Math.min(to, from + maxSeconds), requestedEnd: to };
}

/** Loudness, silences, tempo and beats, tone balance and where someone talks. */
export async function describeAudio(range: ListenRange = {}): Promise<SceneAudioDescription> {
	const { start, end, requestedEnd } = resolveRange(range, MAX_DESCRIBE_SECONDS);
	const signal = await renderSignal({
		plan: scenePlan(),
		start,
		end,
		sampleRate: DESCRIBE_RATE,
		channels: 2,
	});
	const description = await analyze("describe", signal, { offset: start }, { giveAway: true });
	return end < requestedEnd ? { ...description, continuesAt: end } : description;
}

/** The mix as a 16-bit WAV file. */
export async function renderMix({
	sampleRate = 48_000,
	channels = 2,
	...range
}: ListenRange & { sampleRate?: number; channels?: 1 | 2 } = {}): Promise<Uint8Array<ArrayBuffer>> {
	const { start, end } = resolveRange(range, MAX_RENDER_SECONDS);
	return encodeWav(await renderSignal({ plan: scenePlan(), start, end, sampleRate, channels }));
}

/** A labelled picture of the sound over time, as a PNG file. */
export async function renderSpectrogram({
	width,
	height,
	...range
}: ListenRange & { width?: number; height?: number } = {}): Promise<Uint8Array<ArrayBuffer>> {
	const { start, end } = resolveRange(range, MAX_DESCRIBE_SECONDS);
	const signal = await renderSignal({
		plan: scenePlan(),
		start,
		end,
		sampleRate: 44_100,
		channels: 1,
	});
	return analyze("spectrogram", signal, { offset: start, width, height }, { giveAway: true });
}
