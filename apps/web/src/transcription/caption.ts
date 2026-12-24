import type { CaptionChunk, TranscriptionSegment, TranscriptionWord } from "@/transcription/types";
import {
	DEFAULT_WORDS_PER_CAPTION,
	MIN_CAPTION_DURATION_SECONDS,
} from "@/transcription/caption-defaults";

export function buildCaptionChunks({
	segments,
	wordsPerChunk = DEFAULT_WORDS_PER_CAPTION,
	minDuration = MIN_CAPTION_DURATION_SECONDS,
}: {
	segments: TranscriptionSegment[];
	wordsPerChunk?: number;
	minDuration?: number;
}): CaptionChunk[] {
	const captions: CaptionChunk[] = [];
	let globalEndTime = 0;

	for (const segment of segments) {
		if (segment.words?.length) {
			captions.push(...chunkTimedWords({ words: segment.words, wordsPerChunk, minDuration }));
			continue;
		}
		const words = segment.text.trim().split(/\s+/);
		if (words.length === 0 || (words.length === 1 && words[0] === "")) continue;

		const segmentDuration = segment.end - segment.start;
		const wordsPerSecond = words.length / segmentDuration;

		const chunks: string[] = [];
		for (let i = 0; i < words.length; i += wordsPerChunk) {
			chunks.push(words.slice(i, i + wordsPerChunk).join(" "));
		}

		let chunkStartTime = segment.start;
		for (const chunk of chunks) {
			const chunkWords = chunk.split(/\s+/).length;
			const chunkDuration = Math.max(minDuration, chunkWords / wordsPerSecond);
			const adjustedStartTime = Math.max(chunkStartTime, globalEndTime);

			captions.push({
				text: chunk,
				startTime: adjustedStartTime,
				duration: chunkDuration,
			});

			globalEndTime = adjustedStartTime + chunkDuration;
			chunkStartTime += chunkDuration;
		}
	}

	return captions;
}

/** Captions that appear and leave with the words themselves. */
function chunkTimedWords({
	words,
	wordsPerChunk,
	minDuration,
}: {
	words: TranscriptionWord[];
	wordsPerChunk: number;
	minDuration: number;
}): CaptionChunk[] {
	const groups: TranscriptionWord[][] = [];
	for (const word of words) {
		const group = groups.at(-1);
		const previous = group?.at(-1);
		const isBreak = previous && (word.start - previous.end > 0.45 || /[,;:]$/.test(previous.text));
		if (!group || group.length >= wordsPerChunk || (isBreak && group.length > 1)) groups.push([word]);
		else group.push(word);
	}
	return groups.map((group, index) => {
		const start = group[0].start;
		const next = groups[index + 1]?.[0].start ?? Number.POSITIVE_INFINITY;
		const spoken = group[group.length - 1].end - start;
		// Hold short captions long enough to read, but never over the next one,
		// and close tiny gaps so captions don't blink.
		const duration = Math.min(next - start, next - start - spoken < 0.35 ? next - start : Math.max(minDuration, spoken));
		return { text: group.map((word) => word.text).join(" "), startTime: start, duration, words: group };
	});
}
