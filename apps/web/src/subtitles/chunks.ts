// Splits speech into captions that fit a number of letters and lines, breaking where
// people pause, and keeps the time of every word for highlighting.

import { spreadWordTimings } from "@/text/animation/karaoke";
import { splitGraphemes, wrapByLength } from "@/text/wrap";

export interface TimedWord {
	text: string;
	/** Seconds on the timeline. */
	start: number;
	end: number;
}

export interface CaptionText {
	text: string;
	startTime: number;
	duration: number;
	words: TimedWord[];
}

const PAUSE_SECONDS = 0.45;
/** A gap shorter than this is closed, so captions don't blink. */
const BLINK_SECONDS = 0.35;
const MIN_SECONDS = 0.7;

const clean = (text: string) => text.replace(/\s+/g, " ").trim();

/** The words of a stretch of speech; without word times they are shared out by length. */
export function timedWords({ text, start, end, words }: { text: string; start: number; end: number; words?: readonly TimedWord[] }): TimedWord[] {
	const given = (words ?? []).map((word) => ({ ...word, text: clean(word.text) })).filter((word) => word.text);
	if (given.length > 0) return given;
	const split = clean(text).split(" ").filter(Boolean);
	return spreadWordTimings({ words: split, duration: Math.max(0, end - start), start }).map((timing, index) => ({ text: split[index], ...timing }));
}

const length = (text: string) => splitGraphemes(text).length;

/** Lines of similar length, no longer than allowed. */
export function balanceLines({ text, maxChars }: { text: string; maxChars: number }): string[] {
	const greedy = wrapByLength({ text, maxChars });
	if (greedy.length < 2) return greedy;
	const longestWord = Math.max(...text.split(" ").map(length));
	let best = greedy;
	for (let limit = maxChars - 1; limit >= Math.max(longestWord, Math.ceil(length(text) / greedy.length)); limit--) {
		const lines = wrapByLength({ text, maxChars: limit });
		if (lines.length > greedy.length) break;
		best = lines;
	}
	return best;
}

export function chunkWords({ words, maxChars, maxLines }: { words: readonly TimedWord[]; maxChars: number; maxLines: number }): CaptionText[] {
	const groups: TimedWord[][] = [];
	let line = "";
	for (const word of words) {
		const group = groups.at(-1);
		const previous = group?.at(-1);
		const next = line ? `${line} ${word.text}` : word.text;
		const isBreak = previous && (word.start - previous.end > PAUSE_SECONDS || /[.!?…]["'”’)\]]?$/.test(previous.text));
		if (!group || isBreak || wrapByLength({ text: next, maxChars }).length > maxLines) {
			groups.push([word]);
			line = word.text;
		} else {
			group.push(word);
			line = next;
		}
	}
	return groups.map((group, index) => {
		const startTime = group[0].start;
		const spokenUntil = Math.max(startTime + 0.05, group[group.length - 1].end);
		const next = groups[index + 1]?.[0].start ?? Number.POSITIVE_INFINITY;
		const until = next - spokenUntil < BLINK_SECONDS ? next : Math.min(next, Math.max(startTime + MIN_SECONDS, spokenUntil));
		return {
			text: balanceLines({ text: group.map(({ text }) => text).join(" "), maxChars }).join("\n"),
			startTime,
			duration: Math.max(0.05, until - startTime),
			words: group,
		};
	});
}
