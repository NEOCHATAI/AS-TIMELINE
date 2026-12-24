import { describe, expect, test } from "bun:test";
import { buildCaptionChunks } from "../caption";
import { groupWords } from "../words";

const say = (text: string, from = 0, step = 0.3) =>
	text.split(" ").map((word, index) => ({ text: word, start: from + index * step, end: from + index * step + step * 0.8 }));

describe("timed words", () => {
	test("sentences end at punctuation and at pauses", () => {
		const words = [...say("Hello there. How are you", 0), ...say("fine thanks", 5)];
		expect(groupWords({ words }).map((segment) => segment.text)).toEqual(["Hello there.", "How are you", "fine thanks"]);
	});

	test("captions start with their first word and never overlap", () => {
		const captions = buildCaptionChunks({ segments: groupWords({ words: say("one two three four five six seven", 1) }) });
		expect(captions.map((caption) => caption.text)).toEqual(["one two three", "four five six", "seven"]);
		expect(captions[1].startTime).toBeCloseTo(1.9, 5);
		captions.slice(1).forEach((caption, index) => {
			const previous = captions[index];
			expect(previous.startTime + previous.duration).toBeLessThanOrEqual(caption.startTime + 1e-9);
		});
		expect(captions[0].words).toHaveLength(3);
	});

	test("text without word times still becomes captions", () => {
		const captions = buildCaptionChunks({ segments: [{ text: "a b c d", start: 0, end: 4 }] });
		expect(captions.map((caption) => caption.text)).toEqual(["a b c", "d"]);
	});
});
