// What is said in each media file, kept with the project.

import type { TProject } from "@/project/types";
import type { MediaTranscript, SpokenWord, Stretch, Transcripts } from "./types";

const NONE: Transcripts = {};

export const transcriptsOf = (project: TProject | null): Transcripts => project?.transcripts ?? NONE;

/** In order, and joined where less than `gap` seconds lies between them. */
export function joinStretches({ stretches, gap = 0 }: { stretches: readonly Stretch[]; gap?: number }): Stretch[] {
	const joined: [number, number][] = [];
	for (const [from, to] of stretches.filter(([from, to]) => to > from).toSorted((a, b) => a[0] - b[0])) {
		const last = joined.at(-1);
		if (last && from - last[1] <= gap) last[1] = Math.max(last[1], to);
		else joined.push([from, to]);
	}
	return joined;
}

/** What is in `stretches` but not in `without`. */
export function subtractStretches({ stretches, without }: { stretches: readonly Stretch[]; without: readonly Stretch[] }): Stretch[] {
	const taken = joinStretches({ stretches: without });
	return joinStretches({ stretches }).flatMap(([from, to]) => {
		const left: Stretch[] = [];
		let at = from;
		for (const [start, end] of taken) {
			if (end <= at || start >= to) continue;
			if (start > at) left.push([at, start]);
			at = Math.max(at, end);
		}
		if (at < to) left.push([at, to]);
		return left;
	});
}

/** Room around a clip, so trimming it back out a little needs no new listening. */
const MARGIN_SECONDS = 2;
const JOIN_SECONDS = 20;
/** Files this short, or used for this much, are listened to whole. */
const SHORT_SECONDS = 120;
const MOST = 0.5;
/** Less than this at the edge of something already heard holds no word. */
const CRUMB_SECONDS = 0.3;

/** Which parts of a file still have to be listened to. */
export function missingStretches({ used, heard, duration }: { used: readonly Stretch[]; heard: readonly Stretch[]; duration: number }): Stretch[] {
	const inFile = used.map(([from, to]): Stretch => [Math.max(0, from), Math.min(duration, to)]);
	const isHeard = subtractStretches({ stretches: inFile, without: heard }).every(([from, to]) => to - from < CRUMB_SECONDS);
	if (isHeard) return [];
	const share = joinStretches({ stretches: inFile }).reduce((sum, [from, to]) => sum + to - from, 0) / duration;
	const wanted: Stretch[] =
		duration <= SHORT_SECONDS || share >= MOST
			? [[0, duration]]
			: joinStretches({
					stretches: inFile.map(([from, to]) => [Math.max(0, from - MARGIN_SECONDS), Math.min(duration, to + MARGIN_SECONDS)]),
					gap: JOIN_SECONDS,
				});
	return subtractStretches({ stretches: wanted, without: heard }).filter(([from, to]) => to - from >= CRUMB_SECONDS);
}

const overlap = (a: SpokenWord, b: SpokenWord) => Math.min(a.end, b.end) - Math.max(a.start, b.start);

/** Adds what was heard in one more part of the file. */
export function addHeard({
	transcript,
	language,
	words,
	stretch,
}: {
	transcript: MediaTranscript | undefined;
	language: MediaTranscript["language"];
	words: readonly SpokenWord[];
	stretch: Stretch;
}): MediaTranscript {
	const [from, to] = stretch;
	const isInside = ({ start, end }: SpokenWord) => (start + end) / 2 >= from && (start + end) / 2 < to;
	const others = (transcript?.words ?? []).filter((word) => !isInside(word));
	// A word right at the edge can be heard on both sides of it.
	const isKnown = (word: SpokenWord) => others.some((other) => overlap(word, other) > Math.min(word.end - word.start, other.end - other.start) / 2);
	return {
		language,
		words: [...others, ...words.filter((word) => isInside(word) && !isKnown(word))].toSorted((a, b) => a.start - b.start),
		heard: joinStretches({ stretches: [...(transcript?.heard ?? []), stretch], gap: 0.01 }),
	};
}
