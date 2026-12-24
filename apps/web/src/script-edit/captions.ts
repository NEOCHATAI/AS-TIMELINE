// Keeps captions true to what is said when words are cut or corrected.

import { closeGaps, type TickRange } from "@/audio-fx/cut-ranges";
import { captionWords } from "@/subtitles/restyle";
import { formatWordTimings, parseWordTimings } from "@/text/animation/karaoke";
import type { TextElement } from "@/timeline";
import { roundMediaTime, TICKS_PER_SECOND } from "@/wasm";
import type { ScriptWord } from "./types";

const ticks = (time: number) => roundMediaTime({ time });
const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** Captions without word times only say roughly when each word comes. */
const ROUGH_SECONDS = 1.5;

/** The words line by line, as they stand in the caption. */
const linesOf = (caption: TextElement) =>
	String(caption.params.content ?? "")
		.split("\n")
		.map((line) => line.split(/\s+/).filter(Boolean));

const hasTimes = ({ caption, count }: { caption: TextElement; count: number }) => parseWordTimings(caption.params["karaoke.timing"]).length === count;

const isInCuts = ({ time, cuts }: { time: number; cuts: readonly TickRange[] }) => cuts.some(({ start, end }) => time >= start && time < end);

/** Which words of a caption go, by their position in it. */
function wordsToDrop({ caption, cuts, taken }: { caption: TextElement; cuts: readonly TickRange[]; taken: readonly ScriptWord[] }): Set<number> {
	const words = captionWords(caption);
	if (hasTimes({ caption, count: words.length })) {
		return new Set(words.flatMap(({ start, end }, index) => (isInCuts({ time: ((start + end) / 2) * TICKS_PER_SECOND, cuts }) ? [index] : [])));
	}
	// Its times are a guess, so only words that were really cut go. A translation keeps all of its words.
	const dropped = new Set<number>();
	for (const { text, start } of taken) {
		const said = plain(text);
		const at = start / TICKS_PER_SECOND;
		const [nearest] = words
			.map((word, index) => ({ index, distance: Math.abs(word.start - at), isSame: plain(word.text) === said }))
			.filter(({ index, distance, isSame }) => isSame && distance < ROUGH_SECONDS && !dropped.has(index))
			.toSorted((a, b) => a.distance - b.distance);
		if (nearest) dropped.add(nearest.index);
	}
	return dropped;
}

/** A caption without the words that were cut, for as long as the rest of it is said. */
export function trimCaption({ caption, cuts, taken }: { caption: TextElement; cuts: readonly TickRange[]; taken: readonly ScriptWord[] }): TextElement[] {
	const end = caption.startTime + caption.duration;
	const startTime = ticks(closeGaps(caption.startTime, cuts));
	const duration = ticks(closeGaps(end, cuts) - startTime);
	if (duration <= 0) return [];
	if (duration === caption.duration) return [startTime === caption.startTime ? caption : { ...caption, startTime }];

	const words = captionWords(caption);
	const dropped = wordsToDrop({ caption, cuts, taken });
	if (words.length > 0 && dropped.size === words.length) return [];
	let index = 0;
	const content = linesOf(caption)
		.map((line) => line.filter(() => !dropped.has(index++)).join(" "))
		.filter(Boolean)
		.join("\n");
	// Word times count from where the caption would start if it had never been trimmed.
	const zero = startTime - caption.trimStart;
	const timing = formatWordTimings(
		words.flatMap(({ start, end: until }, position) => {
			if (dropped.has(position)) return [];
			const [from, to] = [start, until].map((seconds) => Math.max(0, closeGaps(seconds * TICKS_PER_SECOND, cuts) - zero) / TICKS_PER_SECOND);
			return [{ start: from, end: to }];
		}),
	);
	return [{
		...caption,
		startTime,
		duration,
		params: {
			...caption.params,
			...(dropped.size > 0 && { content }),
			...(hasTimes({ caption, count: words.length }) && { "karaoke.timing": timing }),
		},
	}];
}

/** The caption with one word spelled another way, or the same caption when that word isn't in it. */
export function respellCaption({ caption, from, to, start, end }: { caption: TextElement; from: string; to: string; start: number; end: number }): TextElement {
	const said = plain(from);
	const words = captionWords(caption);
	const isTimed = hasTimes({ caption, count: words.length });
	const slack = (isTimed ? 0.2 : ROUGH_SECONDS) * TICKS_PER_SECOND;
	const [match] = words
		.map((word, index) => ({ index, word, distance: Math.abs(word.start * TICKS_PER_SECOND - start) }))
		.filter(({ word, distance }) => plain(word.text) === said && distance <= Math.max(slack, end - start))
		.toSorted((a, b) => a.distance - b.distance);
	if (!match || !said) return caption;
	const spelled = to.trim().split(/\s+/);
	let index = 0;
	const content = linesOf(caption)
		.map((line) => line.flatMap((word) => (index++ === match.index ? spelled : [word])).join(" "))
		.join("\n");
	if (!isTimed || spelled.length === 1) return { ...caption, params: { ...caption.params, content } };
	// One word became several: they share its time.
	const timings = parseWordTimings(caption.params["karaoke.timing"]).flatMap((timing, position) => {
		if (position !== match.index) return [timing];
		const step = (timing.end - timing.start) / spelled.length;
		return spelled.map((_, part) => ({ start: timing.start + step * part, end: timing.start + step * (part + 1) }));
	});
	return { ...caption, params: { ...caption.params, content, "karaoke.timing": formatWordTimings(timings) } };
}
