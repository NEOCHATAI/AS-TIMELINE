// Speech recognition says when words come to about a tenth of a second. The sound
// itself says exactly where it is quiet between them, which is where cuts belong.

import { autoThresholdDb, levelEnvelope } from "@/audio-analysis/silence";
import { gainToDb } from "@/audio-fx/dsp/levels";
import type { TranscriptionWord } from "@/transcription/types";
import type { SpokenWord, Stretch } from "./types";

/** `levelEnvelope` measures every 10 ms. */
const STEP = 0.01;
/** How far the real edge of a word can be from where it is said to be. */
const REACH_SECONDS = 0.3;
const MIN_QUIET_SECONDS = 0.03;
/** This much quiet between two words is a pause. */
const PAUSE_SECONDS = 0.12;
/**
 * Words that run into each other are parted at a dip in the sound near the time
 * speech recognition gives, which tends to be a little early. Being a tenth of a
 * second off costs as much as a dip that is this much less deep, and four times that at double.
 */
const EARLY_SECONDS = 0.04;
const DB_PER_TENTH = 20;
const MIN_WORD_SECONDS = 0.05;
/** A quiet this long inside a word means two sounds were taken for one. */
const SPLIT_SECONDS = 0.12;
/** An "um" is about this long. Shorter ones are clicks and breaths, longer ones music. */
const SOUND_SECONDS = { min: 0.13, max: 1.3 };
/** Sounds further than this from any word are not part of the talking. */
const SOUND_REACH_SECONDS = 2.5;
const MAX_SOUNDS_IN_PAUSE = 4;
const VOICED_SHARE = 0.55;

interface Span {
	start: number;
	end: number;
}

const length = ({ start, end }: Span) => end - start;
const middle = ({ start, end }: Span) => (start + end) / 2;
const distance = (a: Span, b: Span) => Math.max(0, a.start - b.end, b.start - a.end);
const touches = (a: Span, b: Span) => distance(a, b) < 1e-9;

/** Every stretch below the level that separates speech from the room. */
function findQuiet({ levels, threshold }: { levels: Float32Array; threshold: number }): Span[] {
	const quiet: Span[] = [];
	for (let index = 0; index < levels.length; index++) {
		if (levels[index] >= threshold) continue;
		const from = index;
		while (index < levels.length && levels[index] < threshold) index++;
		const last = quiet.at(-1);
		// One loud moment of 10 ms is a click, not a sound.
		if (last && from * STEP - last.end < STEP * 1.5) last.end = index * STEP;
		else quiet.push({ start: from * STEP, end: index * STEP });
	}
	return quiet.filter((span) => length(span) >= MIN_QUIET_SECONDS - 1e-9);
}

/** The parts of the quiet inside a window. */
function quietIn({ quiet, start, end, min = MIN_QUIET_SECONDS }: { quiet: readonly Span[]; min?: number } & Span): Span[] {
	return quiet
		.map((span) => ({ start: Math.max(span.start, start), end: Math.min(span.end, end) }))
		.filter((span) => length(span) >= min - 1e-9);
}

/** What lies between the quiet parts of a window. */
function soundsIn({ quiet, start, end }: { quiet: readonly Span[] } & Span): Span[] {
	const sounds: Span[] = [];
	let at = start;
	for (const span of quiet) {
		if (span.start > at) sounds.push({ start: at, end: span.start });
		at = Math.max(at, span.end);
	}
	if (end > at) sounds.push({ start: at, end });
	return sounds.filter((span) => length(span) > STEP / 2);
}

/** Whether a stretch has the steady hum of a voice, as "um" has and a breath hasn't. */
export function voicedShare({ samples, sampleRate, start, end }: { samples: Float32Array; sampleRate: number } & Span): number {
	// Every second sample at 16 kHz is plenty for a pitch of up to 400 Hz.
	const skip = Math.max(1, Math.round(sampleRate / 8000));
	const rate = sampleRate / skip;
	const frame = Math.round(0.04 * rate);
	const shortest = Math.floor(rate / 400);
	const longest = Math.ceil(rate / 70);
	const from = Math.floor(start * sampleRate);
	const count = Math.floor((Math.min(samples.length, end * sampleRate) - from) / skip);
	const sound = new Float32Array(Math.max(0, count));
	for (let i = 0; i < sound.length; i++) {
		let sum = 0;
		for (let k = 0; k < skip; k++) sum += samples[from + i * skip + k] ?? 0;
		sound[i] = sum / skip;
	}
	let frames = 0;
	let voiced = 0;
	for (let at = 0; at + frame + longest <= sound.length; at += frame >> 1) {
		frames++;
		let best = 0;
		for (let lag = shortest; lag <= longest; lag++) {
			let product = 0;
			let own = 1e-9;
			let other = 1e-9;
			for (let i = at; i < at + frame; i++) {
				product += sound[i] * sound[i + lag];
				own += sound[i] ** 2;
				other += sound[i + lag] ** 2;
			}
			best = Math.max(best, product / Math.sqrt(own * other));
		}
		if (best > 0.6) voiced++;
	}
	return frames > 0 ? voiced / frames : 0;
}

/** About how long a word takes to say. */
const usualLength = (text: string) => 0.12 + 0.065 * Math.max(1, text.replace(/[^\p{L}\p{N}]/gu, "").length);

/**
 * A word that seems to go on far too long, with a pause in it, took in a sound next
 * to it. It is the part nearest to its usual length, at one end or the other.
 */
function withoutNeighbours({ word, quiet }: { word: TranscriptionWord; quiet: readonly Span[] }): TranscriptionWord {
	const usual = usualLength(word.text);
	if (length(word) < usual * 1.4 + SPLIT_SECONDS) return word;
	const pauses = quietIn({ quiet, start: word.start, end: word.end, min: SPLIT_SECONDS });
	const parts = soundsIn({ quiet: pauses, start: word.start, end: word.end }).filter((part) => length(part) >= 0.05);
	if (parts.length < 2) return word;
	const first = parts[0];
	const last = parts[parts.length - 1];
	const choices = [
		...parts.map(({ end }) => ({ start: first.start, end })),
		...parts.map(({ start }) => ({ start, end: last.end })),
	];
	const best = choices.reduce((a, b) => (Math.abs(length(b) - usual) < Math.abs(length(a) - usual) ? b : a));
	return { ...word, start: best.start, end: best.end };
}

/** What is between two words. */
interface Between {
	/** The quiet after the word before, and the quiet before the word after. */
	first: Stretch;
	last: Stretch;
	/** Voices in between that no word covers. */
	sounds: SpokenWord[];
}

const stretch = ({ start, end }: Span): Stretch => [start, end];
const longest = (spans: readonly Span[]) => spans.reduce((a, b) => (length(b) > length(a) ? b : a));

/** The pause between two words, or null when they run into each other. */
function findPause({
	previous,
	next,
	quiet,
	total,
	isVoice,
}: {
	previous: TranscriptionWord | undefined;
	next: TranscriptionWord | undefined;
	quiet: readonly Span[];
	total: number;
	isVoice: (span: Span) => boolean;
}): Between | null {
	const gap: Span = { start: previous?.end ?? 0, end: Math.max(previous?.end ?? 0, next?.start ?? total) };
	const window: Span = {
		start: previous ? Math.max(previous.start + length(previous) * 0.4, previous.end - REACH_SECONDS) : 0,
		end: next ? Math.min(next.end - length(next) * 0.4, next.start + REACH_SECONDS) : total,
	};
	const pauses = quietIn({ quiet, ...window });
	if (pauses.length > 0) {
		// The recording can start or stop in the middle of a sound.
		if (!previous) pauses.unshift({ start: 0, end: 0 });
		if (!next) pauses.push({ start: total, end: total });
	}
	if (pauses.length === 0) {
		if (previous && next) return null;
		const edge = previous ? total : 0;
		return { first: [edge, edge], last: [edge, edge], sounds: [] };
	}
	if (previous && next && length(gap) < SOUND_SECONDS.min) {
		const best = longest(pauses);
		return length(best) >= PAUSE_SECONDS ? { first: stretch(best), last: stretch(best), sounds: [] } : null;
	}

	// Sounds that begin or end with a word are part of it; the ones on their own may be an "um".
	const slack = 0.06;
	const between = soundsIn({ quiet: pauses, start: pauses[0].start, end: pauses[pauses.length - 1].end });
	const lastOfPrevious = between.findLast((sound) => previous && middle(sound) < previous.end + slack);
	const firstOfNext = between.find((sound) => next && middle(sound) > next.start - slack);
	const from = lastOfPrevious?.end ?? pauses[0].start;
	const to = Math.max(from, firstOfNext?.start ?? pauses[pauses.length - 1].end);
	const nearWord = (sound: Span) => (previous && sound.start - previous.end < SOUND_REACH_SECONDS) || (next && next.start - sound.end < SOUND_REACH_SECONDS);
	const voices = between
		.filter((sound) => sound.start >= from && sound.end <= to && length(sound) >= SOUND_SECONDS.min && length(sound) <= SOUND_SECONDS.max && nearWord(sound) && isVoice(sound));
	const kept = voices.length > MAX_SOUNDS_IN_PAUSE ? [] : voices;
	const quietFrom = (start: number, end: number) => longest(pauses.filter((pause) => pause.start >= start - 1e-9 && pause.end <= end + 1e-9));
	const edges = [from, ...kept.flatMap(({ start, end }) => [start, end]), to];
	const around = Array.from({ length: kept.length + 1 }, (_, index) => stretch(quietFrom(edges[index * 2], edges[index * 2 + 1])));
	return {
		first: around[0],
		last: around[around.length - 1],
		sounds: kept.map((sound, index) => ({ text: "", start: sound.start, end: sound.end, before: around[index], after: around[index + 1] })),
	};
}

/**
 * Where words that run into each other meet: the best row of dips, with room for
 * every word between them. `from` and `to` are the pauses around the whole row.
 */
function findDips({ words, levels, threshold, from, to }: { words: readonly TranscriptionWord[]; levels: Float32Array; threshold: number; from: number; to: number }): number[] {
	const first = Math.floor(from / STEP);
	const count = Math.max(1, Math.min(levels.length, Math.ceil(to / STEP)) - first + 1);
	// Below the level of the room every moment is as good as the other.
	const floor = gainToDb(threshold) - 6;
	const levelAt = (step: number) => Math.max(floor, gainToDb(((levels[step - 1] ?? 0) + (levels[step] ?? 0)) / 2));
	const least = (word: TranscriptionWord) => Math.max(MIN_WORD_SECONDS, length(word) * 0.4) / STEP;

	let costs = new Float64Array(count).fill(Number.POSITIVE_INFINITY);
	costs[0] = 0;
	const cameFrom: Int32Array[] = [];
	for (let index = 1; index < words.length; index++) {
		const expected = words[index].start + EARLY_SECONDS;
		const room = Math.round(least(words[index - 1]));
		const next = new Float64Array(count).fill(Number.POSITIVE_INFINITY);
		const source = new Int32Array(count).fill(-1);
		let cheapest = -1;
		for (let step = room; step < count; step++) {
			if (costs[step - room] < (costs[cheapest] ?? Number.POSITIVE_INFINITY)) cheapest = step - room;
			const off = (first + step) * STEP - expected;
			if (cheapest < 0 || Math.abs(off) > REACH_SECONDS) continue;
			next[step] = costs[cheapest] + levelAt(first + step) + DB_PER_TENTH * (off / 0.1) ** 2;
			source[step] = cheapest;
		}
		costs = next;
		cameFrom.push(source);
	}
	const room = Math.round(least(words[words.length - 1]));
	let at = -1;
	for (let step = 0; step < count; step++) {
		if (costs[step] < (costs[at] ?? Number.POSITIVE_INFINITY) && (at < 0 || step <= count - room)) at = step;
	}
	// Times that leave no room for the words are kept as they are.
	if (at < 0) return words.slice(1).map(({ start }) => start);
	const dips: number[] = [];
	for (let index = cameFrom.length - 1; index >= 0; index--) {
		dips.unshift((first + at) * STEP);
		at = cameFrom[index][at];
	}
	return dips;
}

const round = (seconds: number) => Math.round(seconds * 1000) / 1000;

/** Gives every word its real edges and the quiet around it, and finds voices without a word. Times count from the first sample. */
export function fitWords({ words, samples, sampleRate }: { words: readonly TranscriptionWord[]; samples: Float32Array; sampleRate: number }): SpokenWord[] {
	const total = samples.length / sampleRate;
	const levels = levelEnvelope({ channels: [samples], sampleRate });
	const threshold = 10 ** (autoThresholdDb(levels) / 20);
	const quiet = findQuiet({ levels, threshold });
	const isSaid = (word: Span) => soundsIn({ quiet: quietIn({ quiet, start: Math.max(0, word.start - 0.15), end: Math.min(total, word.end + 0.15) }), start: Math.max(0, word.start - 0.15), end: Math.min(total, word.end + 0.15) }).length > 0;

	// Speech recognition makes words up in silence; those have no sound under them.
	const said = words
		.filter((word) => word.text.trim() && word.start < total && isSaid(word))
		.toSorted((a, b) => a.start - b.start)
		.map((word) => withoutNeighbours({ word: { ...word, end: Math.min(total, Math.max(word.start + 0.02, word.end)) }, quiet }));
	const isVoice = ({ start, end }: Span) => voicedShare({ samples, sampleRate, start, end }) >= VOICED_SHARE;
	const pauses = Array.from({ length: said.length + 1 }, (_, index) =>
		findPause({ previous: said[index - 1], next: said[index], quiet, total, isVoice }),
	);
	const between = pauses.slice(0, 1).filter((pause) => pause !== null);
	for (let start = 0; start < said.length; ) {
		let end = start + 1;
		while (end < said.length && !pauses[end]) end++;
		const pause = pauses[end];
		if (!pause) break;
		const dips = findDips({ words: said.slice(start, end), levels, threshold, from: between[start].last[1], to: pause.first[0] });
		for (const dip of dips) {
			// A dip can be real quiet, such as before a "t".
			const around = quiet.find((span) => touches(span, { start: dip, end: dip }) && length(span) < PAUSE_SECONDS);
			const spot = around ? stretch(around) : ([dip, dip] as const);
			between.push({ first: spot, last: spot, sounds: [] });
		}
		between.push(pause);
		start = end;
	}
	const fitted = said.flatMap((word, index): SpokenWord[] => {
		const { last: before } = between[index];
		const { first: after, sounds } = between[index + 1];
		const start = Math.min(word.end - 0.02, near({ time: word.start, edge: before[1] }));
		return [
			{ text: word.text, start, end: Math.max(start + 0.02, near({ time: word.end, edge: after[0] })), before, after },
			...sounds,
		];
	});
	const all = said.length > 0 ? [...between[0].sounds, ...fitted] : [];
	return all.map(({ text, start, end, before, after }) => ({
		text,
		start: round(start),
		end: round(end),
		before: [round(before[0]), round(before[1])],
		after: [round(after[0]), round(after[1])],
	}));
}

/** The edge of the quiet is where a word starts or ends, when it is close enough to be the same edge. */
function near({ time, edge }: { time: number; edge: number }): number {
	return Math.abs(edge - time) <= REACH_SECONDS + 0.1 ? edge : time;
}
