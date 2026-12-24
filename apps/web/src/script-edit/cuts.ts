import { normalizeRanges, type TickRange } from "@/audio-fx/cut-ranges";
import type { ScriptWord } from "./types";

/**
 * The time to take out for some words. Words next to each other in the text go
 * together with everything between them.
 */
export function cutsFor({ words, keys, ticksPerFrame }: { words: readonly ScriptWord[]; keys: ReadonlySet<string>; ticksPerFrame: number }): TickRange[] {
	const cuts: TickRange[] = [];
	let run: TickRange | null = null;
	for (const word of words) {
		if (word.isCut) continue;
		if (!keys.has(word.key)) {
			run = null;
			continue;
		}
		const own = cutOf({ word, ticksPerFrame });
		if (run) {
			run.start = Math.min(run.start, own.start);
			run.end = Math.max(run.end, own.end);
		} else {
			run = own;
			cuts.push(run);
		}
	}
	return normalizeRanges(cuts);
}

function cutOf({ word: { cutStart, cutEnd, start, end }, ticksPerFrame }: { word: ScriptWord; ticksPerFrame: number }): TickRange {
	if (cutEnd > cutStart) return { start: cutStart, end: cutEnd };
	// Shorter than a frame: at least the frame it is in has to go.
	const from = Math.round(Math.floor(start / ticksPerFrame) * ticksPerFrame);
	return { start: from, end: Math.round(Math.max(from + ticksPerFrame, Math.ceil(end / ticksPerFrame) * ticksPerFrame)) };
}
