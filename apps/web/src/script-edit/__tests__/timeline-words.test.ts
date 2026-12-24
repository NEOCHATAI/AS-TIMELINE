import { describe, expect, test } from "bun:test";
import type { MediaAsset } from "@/media/types";
import type { SceneTracks } from "@/timeline";
import { cutsFor } from "../cuts";
import { scriptWords, usedStretches } from "../timeline-words";
import type { MediaTranscript } from "../types";
import { asset, FRAME, s, seconds, sound, speech, timeline, video } from "./open-project";

const talk = speech({ text: "one two three four five six seven eight" });
const read = ({ tracks, assets = [asset("talk", "video"), asset("music", "audio")], transcripts = { talk } }: { tracks: SceneTracks; assets?: MediaAsset[]; transcripts?: Record<string, MediaTranscript> }) =>
	scriptWords({ tracks, mediaAssets: assets, transcripts, ticksPerFrame: FRAME });
const shown = (words: ReturnType<typeof read>) => words.map(({ text, isCut }) => (isCut ? `-${text}` : text)).join(" ");

describe("words on the timeline", () => {
	test("follow a clip that was moved and trimmed", () => {
		const words = read({ tracks: timeline({ main: [video("a", 10, 1.5, { trimStart: s(1) })] }) });
		expect(shown(words)).toBe("-one -two three four five -six -seven -eight");
		const [three] = words.filter(({ isCut }) => !isCut);
		expect([three.start, three.end].map(seconds)).toEqual([10.1, 10.4]);
	});

	test("follow footage that is sped up, or changes speed", () => {
		const fast = read({ tracks: timeline({ main: [video("a", 0, 2, { retime: { rate: 2 } })] }) });
		expect(shown(fast)).toBe("one two three four five six seven eight");
		expect([fast[1].start, fast[1].end].map(seconds)).toEqual([0.3, 0.45]);
		const ramped = read({ tracks: timeline({ main: [video("a", 0, 3, { retime: { rate: 1, curve: [{ at: 0, rate: 1 }, { at: s(2), rate: 1 }, { at: s(2) + 1, rate: 2 }, { at: s(4), rate: 2 }] } })] }) });
		expect(seconds(ramped[2].start)).toBeCloseTo(1.1, 2);
		expect(seconds(ramped[6].start)).toBeCloseTo(2 + 1.1 / 2, 1);
	});

	test("show what was cut between two pieces, where it was", () => {
		const words = read({ tracks: timeline({ main: [video("a", 0, 1), video("b", 1, 1, { trimStart: s(2) })] }) });
		expect(shown(words)).toBe("one two -three -four five six -seven -eight");
		expect(words.filter(({ text }) => text === "three" || text === "four").map(({ start }) => seconds(start))).toEqual([1, 1]);
	});

	test("don't call a word cut that is heard somewhere else", () => {
		const words = read({ tracks: timeline({ main: [video("a", 0, 1, { trimStart: s(2) }), video("b", 1, 2)] }) });
		expect(shown(words)).toBe("five six one two three four -seven -eight");
	});

	test("leave out muted, silenced and backwards clips", () => {
		const muted = timeline({ main: [video("a", 0, 4)] });
		expect(read({ tracks: { ...muted, main: { ...muted.main, muted: true } } })).toEqual([]);
		expect(read({ tracks: timeline({ main: [video("a", 0, 4, { params: { muted: true } })] }) })).toEqual([]);
		expect(read({ tracks: timeline({ main: [video("a", 0, 4, { isSourceAudioEnabled: false })] }) })).toEqual([]);
		expect(read({ tracks: timeline({ main: [video("a", 0, 4, { retime: { rate: 1, reverse: true } })] }) })).toEqual([]);
	});

	test("come from the audio once it is taken out of the video", () => {
		const tracks = timeline({ main: [video("a", 0, 4, { isSourceAudioEnabled: false })], sounds: [sound("s", 0, 4, { mediaId: "talk" })] });
		expect(new Set(read({ tracks }).map(({ clipId }) => clipId))).toEqual(new Set(["s"]));
	});

	test("count once when two microphones heard them", () => {
		const second = speech({ text: "one two three four five six seven ate" });
		const words = read({
			tracks: timeline({ main: [video("a", 0, 4)], sounds: [sound("mic", 0, 4, { mediaId: "mic" })] }),
			assets: [asset("talk", "video"), asset("mic", "audio")],
			transcripts: { talk, mic: second },
		});
		expect(shown(words)).toBe("one two three four five six seven eight ate");
	});

	test("are found in a timeline inside a clip, also when that clip is trimmed", () => {
		const inside = timeline({ main: [video("in", 1, 4)] });
		const nested = asset("scene:x", "video", { nested: { sceneId: "x", tracks: inside, isMulticam: false } });
		const tracks = timeline({ main: [video("outer", 5, 2, { mediaId: "scene:x", trimStart: s(2) })] });
		const words = read({ tracks, assets: [asset("talk", "video"), nested] });
		expect(shown(words)).toBe("three four five six");
		expect(words[0]).toMatchObject({ clipId: "outer", mediaId: "talk", at: 1.1 });
		expect(seconds(words[0].start)).toBe(5.1);
		expect(usedStretches({ tracks, media: new Map([["talk", asset("talk", "video")], ["scene:x", nested]]) })).toEqual(new Map([["talk", [[0, 4]]]]));
	});
});

describe("where to cut", () => {
	const words = read({ tracks: timeline({ main: [video("a", 0, 4)] }) });
	const cut = (...texts: string[]) =>
		cutsFor({ words, keys: new Set(words.filter(({ text }) => texts.includes(text)).map(({ key }) => key)), ticksPerFrame: FRAME }).map(({ start, end }) => [seconds(start), seconds(end)]);

	test("is a whole frame in the quiet between words", () => {
		expect(cut("three")).toEqual([[1, 1.5]]);
	});

	test("is one stretch for words next to each other, and one each for others", () => {
		expect(cut("three", "four")).toEqual([[1, 2]]);
		expect(cut("two", "four")).toEqual([[0.5, 1], [1.5, 2]]);
	});

	test("takes the rest of the pause along at the ends of a clip", () => {
		expect(cut("one")).toEqual([[0, 0.5]]);
		expect(cut("eight")).toEqual([[3.5, 4]]);
	});

	test("keeps a long lead-in", () => {
		const late: MediaTranscript = { language: "en", heard: [[0, 10]], words: [{ text: "hi", start: 6, end: 6.3, before: [0, 6], after: [6.3, 10] }] };
		const [word] = read({ tracks: timeline({ main: [video("a", 0, 10)] }), transcripts: { talk: late } });
		expect([word.cutStart, word.cutEnd].map(seconds)).toEqual([3, 8.167]);
	});

	test("takes at least a frame", () => {
		const quick: MediaTranscript = { language: "en", heard: [[0, 1]], words: [
			{ text: "so", start: 0.4, end: 0.503, before: [0.4, 0.4], after: [0.503, 0.503] },
			{ text: "a", start: 0.503, end: 0.51, before: [0.503, 0.503], after: [0.51, 0.51] },
		] };
		const fast = read({ tracks: timeline({ main: [video("a", 0, 1)] }), transcripts: { talk: quick } });
		expect(cutsFor({ words: fast, keys: new Set([fast[1].key]), ticksPerFrame: FRAME }).map(({ start, end }) => (end - start) / FRAME)).toEqual([1]);
	});
});
