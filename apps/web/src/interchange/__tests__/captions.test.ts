import { describe, expect, test } from "bun:test";
import { importTimeline } from "../import";
import { secondsToTicks } from "../time";
import { createClip, createTrack, type ExchangeTimeline } from "../types";
import { Warnings } from "../warnings";
import { writeTimeline } from "../write";

const read = async (text: string | Uint8Array<ArrayBuffer>, name: string) => {
	const { timeline, warnings, format } = await importTimeline({ files: [new File([text], name)] });
	return {
		format,
		warnings,
		cues: timeline.tracks[0].clips.map(({ title, start, duration }) => [title?.text, start / 120_000, (start + duration) / 120_000]),
	};
};

describe("subtitles as people really write them", () => {
	test("SRT with a byte-order mark, dots, tags, and a missing number", async () => {
		const { cues, format } = await read(
			"\uFEFF1\r\n00:00:01,000 --> 00:00:02,500 X1:40 X2:600\r\n<i>Hi</i> <font color=\"red\">there</font>\r\nyou\r\n\r\n00:00:03.000-->00:00:04.000\r\n{\\an8}Up top\r\n",
			"a.srt",
		);
		expect(format).toBe("srt");
		expect(cues).toEqual([["Hi there\nyou", 1, 2.5], ["Up top", 3, 4]]);
	});

	test("WebVTT with settings, notes, styles and short times", async () => {
		const { cues, format } = await read(
			"WEBVTT - made by hand\nKind: captions\n\nSTYLE\n::cue { color: red }\n\nNOTE a comment\n\nintro\n00:01.000 --> 00:02.000 align:start position:10%\n<v Ann>Fish &amp; chips\n\n01:00:00.000 --> 01:00:01.000\n1 &lt; 2\n",
			"a.vtt",
		);
		expect(format).toBe("vtt");
		expect(cues).toEqual([["Fish & chips", 1, 2], ["1 < 2", 3600, 3601]]);
	});

	test("cues without text or with backwards times are skipped and counted", async () => {
		const { cues, warnings } = await read(
			"1\n00:00:01,000 --> 00:00:02,000\n\n2\n00:00:05,000 --> 00:00:04,000\nBack\n\n3\n00:00:06,000 --> 00:00:07,000\nFine\n",
			"a.srt",
		);
		expect(cues).toEqual([["Fine", 6, 7]]);
		expect(warnings).toEqual(["2 captions were skipped: no text, or times that make no sense."]);
	});

	test("files saved by old Windows tools", async () => {
		const bytes = new Uint8Array([..."1\n00:00:01,000 --> 00:00:02,000\nCaf"].map((letter) => letter.charCodeAt(0)).concat(0xe9));
		expect((await read(bytes, "a.srt")).cues).toEqual([["Café", 1, 2]]);
	});
});

const timeline = (markers: Array<[number, string]>, length: number): ExchangeTimeline => ({
	name: "x",
	rate: { numerator: 30, denominator: 1 },
	dropFrame: false,
	startTimecode: 0,
	media: [],
	markers: markers.map(([time, name]) => ({ time: secondsToTicks(time), duration: 0, name })),
	tracks: [
		createTrack({ id: "v", kind: "video", clips: [createClip({ id: "c", name: "c", start: 0, duration: secondsToTicks(length), title: { text: "Title" } })] }),
	],
});

describe("YouTube chapters", () => {
	const write = (markers: Array<[number, string]>, length: number) => {
		const warnings = new Warnings();
		return { text: writeTimeline({ format: "chapters", timeline: timeline(markers, length), warnings }), warnings: warnings.list() };
	};

	test("a good list", () => {
		expect(write([[0, "Start"], [65, "The  boat"], [600, ""]], 900)).toEqual({ text: "0:00 Start\n1:05 The boat\n10:00 Chapter 3\n", warnings: [] });
	});

	test("past an hour every line has hours", () => {
		expect(write([[0, "A"], [20, "B"], [3700, "C"]], 4000).text).toBe("0:00:00 A\n0:00:20 B\n1:01:40 C\n");
	});

	test("YouTube's rules are explained", () => {
		const { text, warnings } = write([[4, "Late"]], 60);
		expect(text).toBe("0:00 Intro\n0:04 Late\n");
		expect(warnings).toEqual([
			'YouTube needs a chapter at 0:00, so "Intro" was added.',
			"YouTube only shows chapters when there are at least three.",
			"YouTube ignores chapters shorter than 10 seconds, and at least one is.",
		]);
		expect(() => write([], 60)).toThrow(/no markers/);
	});
});
