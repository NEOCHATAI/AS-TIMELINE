import { describe, expect, test } from "bun:test";
import type { ScriptWord } from "../types";
import { findSpoken, formatTime, searchWords, stepWord, toBlocks, toSearchable, wordsToText } from "../view";
import { s } from "./open-project";

/** One word every half second. A minus in front makes it a cut word. */
const script = (text: string, more: Partial<ScriptWord> = {}): ScriptWord[] => {
	let at = 0;
	return text.split(" ").map((word, index) => {
		const isCut = word.startsWith("-");
		const start = at;
		if (!isCut) at += 0.5;
		const place = { start: s(start), end: s(start + (isCut ? 0 : 0.3)) };
		return { key: `k${index}`, clipId: isCut ? "" : "a", mediaId: "talk", at: index, text: isCut ? word.slice(1) : word, ...place, cutStart: 0, cutEnd: 0, isCut, ...more };
	});
};
const none = new Set<string>();
const shown = (options: Partial<Parameters<typeof toBlocks>[0]> & { words: ScriptWord[] }) =>
	toBlocks({ showCut: true, opened: none, ...options }).map((block) => (block.kind === "cut" ? `[${block.count}]` : block.words.map(({ text, isCut }) => (isCut ? `-${text}` : text)).join(" ")));

describe("laying out the script", () => {
	test("shows cut words in place, or not at all", () => {
		const words = script("one -two three");
		expect(shown({ words })).toEqual(["one -two three"]);
		expect(shown({ words, showCut: false })).toEqual(["one three"]);
	});

	test("folds a long row of cut words, and opens it again", () => {
		const cut = Array.from({ length: 30 }, (_, index) => `-w${index}`).join(" ");
		const words = script(`one ${cut} two`);
		expect(shown({ words })).toEqual(["one", "[30]", "two"]);
		expect(shown({ words, opened: new Set(["k1"]) })[0]).toStartWith("one -w0");
	});

	test("starts a paragraph after a pause, a sentence or another recording", () => {
		const words = script("a b c d");
		words[2] = { ...words[2], start: s(5), end: s(5.3) };
		words[3] = { ...words[3], start: s(5.5), end: s(5.8), mediaId: "other" };
		expect(shown({ words })).toEqual(["a b", "c", "d"]);
		const long = script(`${"word ".repeat(30)}end. next one`);
		expect(shown({ words: long }).map((text) => text.split(" ").length)).toEqual([31, 2]);
		expect(shown({ words: script("word ".repeat(200).trim()) }).map((text) => text.split(" ").length)).toEqual([80, 80, 40]);
		expect(toBlocks({ words, showCut: true, opened: none })[1]).toMatchObject({ key: "k2", start: s(5) });
	});

	test("cutting a word doesn't move the words after it to other paragraphs", () => {
		const before = script("word ".repeat(200).trim());
		const after = before.map((word, index) => (index === 10 ? { ...word, isCut: true } : word));
		const starts = (words: ScriptWord[]) => toBlocks({ words, showCut: true, opened: none }).map(({ key }) => key);
		expect(starts(after)).toEqual(starts(before));
	});
});

describe("searching", () => {
	const words = script("Well, the Café is -very open. The cafe closes");
	test("finds words and phrases whatever their capitals, accents and commas", () => {
		expect(searchWords({ script: toSearchable(words), query: "cafe" })).toEqual([[2, 2], [7, 7]]);
		expect(searchWords({ script: toSearchable(words), query: "THE café" })).toEqual([[1, 2], [6, 7]]);
		expect(searchWords({ script: toSearchable(words), query: "clo" })).toEqual([[8, 8]]);
	});
	test("reads across a cut, and finds nothing for nothing", () => {
		expect(searchWords({ script: toSearchable(words), query: "is open" })).toEqual([[3, 5]]);
		expect(searchWords({ script: toSearchable(words), query: "very" })).toEqual([]);
		expect(searchWords({ script: toSearchable(words), query: " , " })).toEqual([]);
	});
	test("works without spaces", () => {
		expect(searchWords({ script: toSearchable(script("今日 は 天気 が いい")), query: "は天気" })).toEqual([[1, 2]]);
	});
});

test("copies as text", () => {
	const words = script("Hello there, friend");
	words.splice(1, 0, { ...words[0], text: "" });
	expect(wordsToText(words)).toBe("Hello there, friend");
	expect(wordsToText(script("今日 は OK です"))).toBe("今日は OK です");
});

test("marks the word being said, and none in a long pause", () => {
	const words = script("a b c");
	words[2] = { ...words[2], start: s(5), end: s(5.3) };
	const at = (seconds: number) => findSpoken({ words, time: s(seconds) })?.text;
	expect([at(0), at(0.45), at(0.5), at(0.9), at(2), at(5.1), at(6)]).toEqual(["a", "a", "b", "b", undefined, "c", undefined]);
	expect(findSpoken({ words: [], time: 0 })).toBeNull();
});

test("steps over cut words and stops at the ends", () => {
	const words = script("a -b c");
	expect([stepWord({ words, from: 0, step: 1 }), stepWord({ words, from: 2, step: 1 }), stepWord({ words, from: 2, step: -1 }), stepWord({ words, from: 0, step: -1 })]).toEqual([2, 2, 0, 0]);
});

test("writes times the way people read them", () => {
	expect([formatTime(0), formatTime(s(65.9)), formatTime(s(3723))]).toEqual(["0:00", "1:05", "1:02:03"]);
});
