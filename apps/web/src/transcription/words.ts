import type { TranscriptionSegment, TranscriptionWord } from "./types";

const PAUSE_SECONDS = 0.7;
const MAX_PHRASE_SECONDS = 8;

/** Joins words into sentences: a new one starts after . ! ? or a pause. */
export function groupWords({ words }: { words: readonly TranscriptionWord[] }): TranscriptionSegment[] {
	const segments: TranscriptionSegment[] = [];
	let current: TranscriptionWord[] = [];
	const close = () => {
		if (current.length === 0) return;
		segments.push({
			text: current.map((word) => word.text).join(" "),
			start: current[0].start,
			end: current[current.length - 1].end,
			words: current,
		});
		current = [];
	};
	for (const word of words) {
		const previous = current.at(-1);
		if (previous) {
			const isPause = word.start - previous.end > PAUSE_SECONDS;
			const isSentenceEnd = /[.!?…]["')\]]?$/.test(previous.text);
			const isLong = word.end - current[0].start > MAX_PHRASE_SECONDS;
			if (isPause || isSentenceEnd || isLong) close();
		}
		current.push(word);
	}
	close();
	return segments;
}
