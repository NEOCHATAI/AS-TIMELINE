import { describe, expect, test } from "bun:test";
import type { SceneTracks } from "@/timeline";
import { getScriptWords, cutWords, correctWord, transcribeScript } from "../actions";
import { type Ears, findBlockEnd } from "../listen";
import { hasUnheard } from "../timeline-words";
import { addHeard, missingStretches, transcriptsOf } from "../transcripts";
import type { MediaTranscript, SpokenWord } from "../types";
import { asset, openProject, s, sound, timeline, video } from "./open-project";

const RATE = 16_000;

/** A file where somebody says a number every second, from 0.3 to 0.7 after the second. */
function talker({ music = [], onRead }: { music?: string[]; onRead?: () => void } = {}) {
	const reads: [string, number, number][] = [];
	let heardFrom = 0;
	const ears: Ears = {
		async read({ asset: { id }, from, to }) {
			onRead?.();
			reads.push([id, from, to]);
			heardFrom = from;
			return Float32Array.from({ length: Math.round((to - from) * RATE) }, (_, index) => {
				const time = from + index / RATE;
				const part = time % 1;
				return part > 0.3 && part < 0.7 ? Math.sin(2 * Math.PI * 150 * time) * 0.3 : 0;
			});
		},
		async recognise({ samples }) {
			const from = heardFrom;
			const to = from + samples.length / RATE;
			return Array.from({ length: Math.ceil(to) }, (_, second) => second)
				.filter((second) => second + 0.7 > from && second + 0.3 < to)
				.map((second) => ({ text: `n${second}`, start: Math.max(0, second + 0.3 - from), end: Math.min(to, second + 0.7) - from }));
		},
		speechScore: async () => (music.includes(reads.at(-1)?.[0] ?? "") ? 0.1 : 0.9),
	};
	return { ears, reads };
}

const said = (transcript: MediaTranscript | undefined) => transcript?.words.map(({ text }) => text).join(" ");
const numbers = (from: number, to: number) => Array.from({ length: to - from }, (_, index) => `n${from + index}`).join(" ");
const open = ({ tracks, seconds }: { tracks: SceneTracks; seconds: number }) => openProject({ tracks, assets: [asset("talk", "video", { duration: seconds }), asset("music", "audio", { duration: seconds })] });
const stored = (editor: ReturnType<typeof open>) => transcriptsOf(editor.project.getActive());
const isUnheard = (editor: ReturnType<typeof open>) => hasUnheard({ tracks: editor.scenes.getActiveScene().tracks, mediaAssets: editor.media.getAssets(), transcripts: stored(editor) });

describe("listening to the timeline", () => {
	test("keeps every word with the media file, and never listens twice", async () => {
		const editor = open({ tracks: timeline({ main: [video("a", 0, 5, { trimStart: s(3) })] }), seconds: 20 });
		const { ears, reads } = talker();
		expect(isUnheard(editor)).toBe(true);
		expect(await transcribeScript({ editor, ears })).toEqual({ words: 20, music: [] });
		expect(said(stored(editor).talk)).toBe(numbers(0, 20));
		expect(getScriptWords({ editor }).filter(({ isCut }) => !isCut).map(({ text }) => text).join(" ")).toBe(numbers(3, 8));
		expect(isUnheard(editor)).toBe(false);
		reads.length = 0;
		cutWords({ editor, keys: [getScriptWords({ editor }).find(({ text }) => text === "n5")?.key ?? ""] });
		expect(await transcribeScript({ editor, ears })).toEqual({ words: 0, music: [] });
		expect(reads).toEqual([]);
	});

	test("hears only what is used of a long file, and the rest when it is needed", async () => {
		const editor = open({ tracks: timeline({ main: [video("a", 0, 30, { trimStart: s(100) })] }), seconds: 1000 });
		const { ears } = talker();
		await transcribeScript({ editor, ears });
		expect(stored(editor).talk.heard).toEqual([[98, 132]]);
		expect(said(stored(editor).talk)).toBe(numbers(98, 132));
		editor.timeline.updateElements({ updates: [{ trackId: "main", elementId: "a", patch: { duration: s(60) } }] });
		expect(isUnheard(editor)).toBe(true);
		await transcribeScript({ editor, ears });
		expect(said(stored(editor).talk)).toBe(numbers(98, 162));
	});

	test("splits a long recording in the pauses, without losing or doubling a word", async () => {
		const editor = open({ tracks: timeline({ main: [video("a", 0, 700)] }), seconds: 700 });
		const { ears, reads } = talker();
		const shares: number[] = [];
		expect((await transcribeScript({ editor, ears, onProgress: ({ share }) => shares.push(share) })).words).toBe(700);
		expect(said(stored(editor).talk)).toBe(numbers(0, 700));
		expect(reads).toHaveLength(3);
		expect(shares.at(-1)).toBeCloseTo(1, 5);
		expect(shares).toEqual(shares.toSorted((a, b) => a - b));
	});

	test("leaves music out until it is told to listen to it", async () => {
		const editor = open({ tracks: timeline({ main: [video("a", 0, 5)], sounds: [sound("m", 0, 5)] }), seconds: 5 });
		const { ears } = talker({ music: ["music"] });
		expect(await transcribeScript({ editor, ears })).toEqual({ words: 5, music: ["music"] });
		expect(said(stored(editor).music)).toBe("");
		expect(isUnheard(editor)).toBe(false);
		correctWord({ editor, key: getScriptWords({ editor })[0].key, text: "zero" });
		expect((await transcribeScript({ editor, ears, withMusic: true })).words).toBe(5);
		expect(said(stored(editor).talk)).toStartWith("zero n1");
		expect((await transcribeScript({ editor, ears, again: true })).words).toBe(10);
		expect(said(stored(editor).talk)).toBe(numbers(0, 5));
		expect(said(stored(editor).music)).toBe(numbers(0, 5));
	});

	test("keeps what was heard when it is stopped, and goes on from there", async () => {
		const editor = open({ tracks: timeline({ main: [video("a", 0, 700)] }), seconds: 700 });
		const stop = new AbortController();
		let count = 0;
		const first = talker({ onRead: () => ++count === 2 && stop.abort() });
		await expect(transcribeScript({ editor, ears: first.ears, signal: stop.signal })).rejects.toThrow("cancelled");
		const heardUntil = stored(editor).talk.heard[0][1];
		expect(heardUntil).toBeGreaterThan(280);
		const second = talker();
		await transcribeScript({ editor, ears: second.ears });
		expect(second.reads[0][1]).toBeGreaterThan(280);
		expect(said(stored(editor).talk)).toBe(numbers(0, 700));
	});

	test("isn't undone, and keeps corrected words", async () => {
		const editor = open({ tracks: timeline({ main: [video("a", 0, 5)] }), seconds: 5 });
		const { ears } = talker();
		await transcribeScript({ editor, ears });
		expect(editor.command.canUndo()).toBe(false);
		correctWord({ editor, key: getScriptWords({ editor })[2].key, text: "two" });
		await transcribeScript({ editor, ears });
		expect(said(stored(editor).talk)).toBe("n0 n1 two n3 n4");
	});

	test("says so when nothing has sound", async () => {
		const editor = open({ tracks: timeline({}), seconds: 5 });
		await expect(transcribeScript({ editor, ears: talker().ears })).rejects.toThrow("Nothing on the timeline has sound");
	});
});

test("a block ends in the longest pause near its end", () => {
	const samples = Float32Array.from({ length: 40 * RATE }, (_, index) => {
		const time = index / RATE;
		const isQuiet = (time > 5 && time < 8) || (time > 30 && time < 31) || (time > 36 && time < 36.2);
		return isQuiet ? 0 : Math.sin(2 * Math.PI * 150 * time) * 0.3;
	});
	expect(findBlockEnd({ samples, sampleRate: RATE })).toBeCloseTo(30.5, 1);
	const steady = Float32Array.from({ length: 40 * RATE }, (_, index) => Math.sin((2 * Math.PI * 150 * index) / RATE) * 0.3);
	expect(findBlockEnd({ samples: steady, sampleRate: RATE })).toBeGreaterThanOrEqual(20);
});

describe("which parts to listen to", () => {
	test("a short or mostly used file whole, else what is used with some room", () => {
		expect(missingStretches({ used: [[5, 6]], heard: [], duration: 60 })).toEqual([[0, 60]]);
		expect(missingStretches({ used: [[0, 400]], heard: [], duration: 700 })).toEqual([[0, 700]]);
		expect(missingStretches({ used: [[100, 130], [140, 150], [500, 510]], heard: [], duration: 1000 })).toEqual([[98, 152], [498, 512]]);
	});

	test("nothing that was heard already", () => {
		expect(missingStretches({ used: [[100, 130]], heard: [[98, 132]], duration: 1000 })).toEqual([]);
		expect(missingStretches({ used: [[100, 140]], heard: [[98, 132]], duration: 1000 })).toEqual([[132, 142]]);
	});
});

test("a word heard on both sides of an edge is kept once", () => {
	const word = (text: string, start: number, end: number): SpokenWord => ({ text, start, end, before: [start, start], after: [end, end] });
	const first = addHeard({ transcript: undefined, language: "en", words: [word("one", 0, 0.5), word("edge", 0.7, 1.2)], stretch: [0, 1] });
	const both = addHeard({ transcript: first, language: "en", words: [word("edge", 0.8, 1.25), word("two", 1.5, 1.9)], stretch: [1, 2] });
	expect(both.words.map(({ text }) => text)).toEqual(["one", "edge", "two"]);
	expect(both.heard).toEqual([[0, 2]]);
});
