import { describe, expect, test } from "bun:test";
import type { EditorCore } from "@/core";
import type { TextElement } from "@/timeline";
import { captionsFromScript, correctQuote, correctWord, cutQuotes, cutWords, getScriptWords, readScript } from "../actions";
import { transcriptsOf } from "../transcripts";
import { asset, openProject, places, s, seconds, sound, speech, text, timeline, video } from "./open-project";

const talk = speech({ text: "one two three four five six seven eight" });
const tracksOf = (editor: EditorCore) => editor.scenes.getActiveScene().tracks;
const script = (editor: EditorCore) => getScriptWords({ editor }).map(({ text: word, isCut }) => (isCut ? `-${word}` : word)).join(" ");
const cut = (editor: EditorCore, ...texts: string[]) =>
	cutWords({ editor, keys: getScriptWords({ editor }).filter(({ text: word, isCut }) => !isCut && texts.includes(word)).map(({ key }) => key) });
const caption = (id: string, start: number, duration: number, content: string, timing?: string): TextElement =>
	text(id, start, duration, { content, "caption.style": "clean", ...(timing && { "karaoke.timing": timing }) });

describe("cutting words", () => {
	test("takes exactly that part out and closes the gap", () => {
		const editor = openProject({ tracks: timeline({ main: [video("a", 0, 4), video("b", 4, 2, { trimStart: s(4), mediaId: "other" })] }), transcripts: { talk } });
		expect(cut(editor, "three", "four")).toEqual({ words: 2, seconds: 1 });
		expect(places(tracksOf(editor).main.elements)).toEqual([[0, 1, 0], [1, 2, 2], [3, 2, 4]]);
		expect(script(editor)).toBe("one two -three -four five six seven eight");
	});

	test("is one step to undo, and brings the words back with the video", () => {
		const tracks = timeline({ main: [video("a", 0, 4)], sounds: [sound("m", 0, 4)] });
		const editor = openProject({ tracks, transcripts: { talk } });
		cut(editor, "two", "five");
		expect(script(editor)).toBe("one -two three four -five six seven eight");
		editor.command.undo();
		expect(tracksOf(editor)).toEqual(tracks);
		expect(script(editor)).toBe("one two three four five six seven eight");
		expect(editor.command.canUndo()).toBe(false);
		editor.command.redo();
		expect(script(editor)).toBe("one -two three four -five six seven eight");
	});

	test("joins with a fade too short to hear, and keeps fades set by hand", () => {
		const editor = openProject({ tracks: timeline({ main: [video("a", 0, 4, { params: { "audio.fadeIn": 1, "audio.fadeOut": 0.5 } })] }), transcripts: { talk } });
		cut(editor, "three");
		const fades = () => tracksOf(editor).main.elements.map(({ params }) => [params["audio.fadeIn"], params["audio.fadeOut"]]);
		expect(fades()).toEqual([[1, 0.015], [0.015, 0.5]]);
		cut(editor, "one");
		expect(fades()).toEqual([[1, 0.015], [0.015, 0.5]]);
	});

	test("cuts sped-up footage by its own words", () => {
		const editor = openProject({ tracks: timeline({ main: [video("a", 0, 2, { retime: { rate: 2 } })] }), transcripts: { talk } });
		cut(editor, "three", "four");
		// Half a second of timeline is a whole second of footage.
		expect(places(tracksOf(editor).main.elements)).toEqual([[0, 0.5, 0], [0.5, 1, 2]]);
		expect(script(editor)).toBe("one two -three -four five six seven eight");
	});

	test("stays on the right words where the speed changes", () => {
		const curve = [{ at: 0, rate: 1 }, { at: s(4), rate: 2 }];
		const editor = openProject({ tracks: timeline({ main: [video("a", 0, 2.7725833, { retime: { rate: 1, curve } })] }), transcripts: { talk } });
		cut(editor, "four", "seven");
		expect(script(editor)).toBe("one two three -four five six -seven eight");
		const [first, second, third] = tracksOf(editor).main.elements;
		expect(first.startTime + first.duration).toBe(second.startTime);
		expect(second.startTime + second.duration).toBe(third.startTime);
	});

	test("keeps audio taken from the video in step with it", () => {
		const editor = openProject({
			tracks: timeline({ main: [video("a", 0, 4, { isSourceAudioEnabled: false })], sounds: [sound("s", 0.1, 3.8, { mediaId: "talk", trimStart: 0.1 })] }),
			transcripts: { talk },
		});
		cut(editor, "three");
		expect(places(tracksOf(editor).main.elements)).toEqual([[0, 1, 0], [1, 2.5, 1.5]]);
		expect(places(tracksOf(editor).audio[0].elements)).toEqual([[0.1, 0.9, 0.1], [1, 2.4, 1.5]]);
	});

	test("cuts a second camera or microphone with it, whatever it heard", () => {
		const editor = openProject({
			tracks: timeline({ main: [video("a", 0, 4)], over: [video("cam", 0, 4, { mediaId: "cam", params: { muted: true } })], sounds: [sound("mic", 0, 4, { mediaId: "mic", params: { muted: true } })] }),
			assets: [asset("talk", "video"), asset("cam", "video"), asset("mic", "audio")],
			transcripts: { talk },
		});
		cut(editor, "three");
		expect(places(tracksOf(editor).overlay[0].elements)).toEqual([[0, 1, 0], [1, 2.5, 1.5]]);
		expect(places(tracksOf(editor).audio[0].elements)).toEqual([[0, 1, 0], [1, 2.5, 1.5]]);
	});

	test("lets music, titles and silent pictures run on", () => {
		const editor = openProject({
			tracks: timeline({
				main: [video("a", 0, 4)],
				over: [video("broll", 0.5, 2, { mediaId: "broll" }), video("late", 3, 1, { mediaId: "broll" })],
				titles: [text("across", 0.5, 1.5), text("inside", 2.05, 0.2), text("after", 3, 1)],
				sounds: [sound("m", 0, 4)],
			}),
			assets: [asset("talk", "video"), asset("broll", "video", { hasAudio: false }), asset("music", "audio")],
			transcripts: { talk },
		});
		cut(editor, "four", "five");
		const { overlay, audio } = tracksOf(editor);
		// 1.5 to 2.5 went.
		expect(places(audio[0].elements)).toEqual([[0, 3, 0]]);
		expect(places(overlay[1].elements)).toEqual([[0.5, 1, 0], [2, 1, 0]]);
		expect(overlay[0].elements.map(({ id, startTime, duration }) => [id, seconds(startTime), seconds(duration)])).toEqual([["across", 0.5, 1], ["after", 2, 1]]);
	});

	test("closes the gap on every track when the voice is only on an audio track", () => {
		const editor = openProject({
			tracks: timeline({ main: [video("pictures", 0, 2, { mediaId: "broll" }), video("next", 2, 2, { mediaId: "broll" })], sounds: [sound("voice", 0, 4, { mediaId: "talk" })] }),
			assets: [asset("talk", "audio"), asset("broll", "video", { hasAudio: false })],
			transcripts: { talk },
		});
		cut(editor, "two");
		expect(places(tracksOf(editor).main.elements)).toEqual([[0, 1.5, 0], [1.5, 2, 0]]);
		expect(places(tracksOf(editor).audio[0].elements)).toEqual([[0, 0.5, 0], [0.5, 3, 1]]);
	});

	test("moves markers along, and beats with their music", () => {
		const editor = openProject({
			tracks: timeline({ main: [video("a", 0, 4)], sounds: [sound("m", 0, 3)], moreSounds: [sound("late", 3, 1)] }),
			transcripts: { talk },
			bookmarks: [{ time: s(0.5) }, { time: s(1.2), note: "in" }, { time: s(2) }, { time: s(2.2), note: "Beat" }, { time: s(2.8), note: "Beat" }, { time: s(3.5), note: "Beat" }],
		});
		cut(editor, "three");
		expect(editor.scenes.getActiveScene().bookmarks.map(({ time }) => seconds(time))).toEqual([0.5, 1, 1.5, 2.2, 3]);
		editor.command.undo();
		expect(editor.scenes.getActiveScene().bookmarks).toHaveLength(6);
	});

	test("takes a whole clip away with all its words", () => {
		const editor = openProject({ tracks: timeline({ main: [video("a", 0, 1), video("b", 1, 1, { trimStart: s(1) }), video("c", 2, 2, { trimStart: s(2) })] }), transcripts: { talk } });
		cut(editor, "three", "four");
		expect(places(tracksOf(editor).main.elements)).toEqual([[0, 1, 0], [1, 2, 2]]);
		cut(editor, "one", "two", "five", "six", "seven", "eight");
		expect(tracksOf(editor).main.elements).toEqual([]);
	});

	test("keeps the playhead on the same moment", () => {
		const editor = openProject({ tracks: timeline({ main: [video("a", 0, 4)] }), transcripts: { talk } });
		editor.playback.seek({ time: s(3) });
		cut(editor, "three");
		expect(seconds(editor.playback.getCurrentTime())).toBe(2.5);
	});

	test("says what is wrong instead of cutting something else", () => {
		const editor = openProject({ tracks: timeline({ main: [video("a", 0, 4)] }), transcripts: { talk } });
		expect(() => cutWords({ editor, keys: [] })).toThrow("Select the words");
		expect(() => cutWords({ editor, keys: ["a/talk@99"] })).toThrow("not on the timeline any more");
		const locked = timeline({ main: [video("a", 0, 4)] });
		const shut = openProject({ tracks: { ...locked, main: Object.assign({}, locked.main, { locked: true }) }, transcripts: { talk } });
		expect(() => cut(shut, "one")).toThrow("locked");
	});
});

describe("captions", () => {
	const words = "0.1-0.4 0.6-0.9 1.1-1.4 1.6-1.9";
	test("lose the words that were cut and stay in time", () => {
		const editor = openProject({
			tracks: timeline({ main: [video("a", 0, 4)], titles: [caption("c1", 0, 2, "one two\nthree four", words), caption("c2", 2, 2, "five six\nseven eight", words)] }),
			transcripts: { talk },
		});
		cut(editor, "three", "seven", "eight");
		const [c1, c2] = tracksOf(editor).overlay[0].elements as TextElement[];
		expect([c1.params.content, seconds(c1.startTime), seconds(c1.duration)]).toEqual(["one two\nfour", 0, 1.5]);
		expect(c1.params["karaoke.timing"]).toBe("0.1-0.4 0.6-0.9 1.1-1.4");
		expect([c2.params.content, seconds(c2.startTime), seconds(c2.duration)]).toEqual(["five six", 1.5, 1]);
		expect(c2.params["karaoke.timing"]).toBe("0.1-0.4 0.6-0.9");
		expect(c2.params["caption.style"]).toBe("clean");
	});

	test("go when nothing of them is left, and only move when nothing in them was cut", () => {
		const editor = openProject({
			tracks: timeline({ main: [video("a", 0, 4)], titles: [caption("c1", 0, 1, "one two", "0.1-0.4 0.6-0.9"), caption("c2", 1, 1, "three four", "0.1-0.4 0.6-0.9")] }),
			transcripts: { talk },
		});
		const [, second] = tracksOf(editor).overlay[0].elements;
		cut(editor, "one", "two");
		expect(tracksOf(editor).overlay[0].elements as TextElement[]).toEqual([{ ...second, startTime: s(0) } as TextElement]);
	});

	test("without word times lose the same words, and a translation loses none", () => {
		const editor = openProject({
			tracks: timeline({ main: [video("a", 0, 4)], titles: [caption("c1", 0, 2, "One, two, three four."), caption("c2", 2, 2, "cinq six sept huit")] }),
			transcripts: { talk },
		});
		cut(editor, "two", "seven");
		const contents = () => (tracksOf(editor).overlay[0].elements as TextElement[]).map(({ params, duration }) => [params.content, seconds(duration)]);
		expect(contents()).toEqual([["One, three four.", 1.5], ["cinq six sept huit", 1.5]]);
	});

	test("trimmed at the start keep their word times", () => {
		const trimmed = { ...caption("c1", 0.5, 1.5, "one two three four", words), trimStart: s(0.5) };
		const editor = openProject({ tracks: timeline({ main: [video("a", 0, 4)], titles: [trimmed] }), transcripts: { talk } });
		cut(editor, "three");
		const [c1] = tracksOf(editor).overlay[0].elements as TextElement[];
		expect([seconds(c1.startTime), seconds(c1.duration), c1.params.content]).toEqual([0.5, 1, "one two four"]);
		expect(String(c1.params["karaoke.timing"]).split(" ").slice(1)).toEqual(["0.6-0.9", "1.1-1.4"]);
	});

	test("can be made from the script", () => {
		const editor = openProject({ tracks: timeline({ main: [video("a", 0, 4)] }), transcripts: { talk } });
		cut(editor, "two");
		captionsFromScript({ editor, look: { styleId: "clean" } });
		const content = (tracksOf(editor).overlay[0].elements as TextElement[]).map(({ params }) => String(params.content).replaceAll("\n", " ")).join(" ");
		expect(content).toBe("one three four five six seven eight");
	});
});

describe("correcting a word", () => {
	test("changes the script and the captions, not the video, in one step", () => {
		const editor = openProject({
			tracks: timeline({ main: [video("a", 0, 4)], titles: [caption("c1", 0, 2, "one two\nthree four", "0.1-0.4 0.6-0.9 1.1-1.4 1.6-1.9")] }),
			transcripts: { talk },
		});
		const { main } = tracksOf(editor);
		const [, , three] = getScriptWords({ editor });
		correctWord({ editor, key: three.key, text: " Tree  house " });
		expect(script(editor)).toBe("one two Tree house four five six seven eight");
		const [c1] = tracksOf(editor).overlay[0].elements as TextElement[];
		expect(c1.params.content).toBe("one two\nTree house four");
		expect(c1.params["karaoke.timing"]).toBe("0.1-0.4 0.6-0.9 1.1-1.25 1.25-1.4 1.6-1.9");
		expect(tracksOf(editor).main).toBe(main);
		editor.command.undo();
		expect(script(editor)).toBe("one two three four five six seven eight");
		expect((tracksOf(editor).overlay[0].elements as TextElement[])[0].params.content).toBe("one two\nthree four");
		expect(transcriptsOf(editor.project.getActive()).talk).toEqual(talk);
	});

	test("won't take an empty word", () => {
		const editor = openProject({ tracks: timeline({ main: [video("a", 0, 4)] }), transcripts: { talk } });
		expect(() => correctWord({ editor, key: getScriptWords({ editor })[0].key, text: " " })).toThrow("press Delete");
	});
});

describe("editing by quoting the script", () => {
	const plan = speech({ text: "The plan is good. The plant is _ green. The plan works" });
	const open = () => openProject({ tracks: timeline({ main: [video("a", 0, 6)] }), transcripts: { talk: plan } });

	test("reads as sentences with times", () => {
		const { sentences, hasUnheardClips } = readScript({ editor: open() });
		expect(sentences.map(({ text: said }) => said)).toEqual(["The plan is good.", "The plant is [sound] green.", "The plan works"]);
		expect(sentences[1]).toMatchObject({ start: 2.1, end: 4.4 });
		expect(hasUnheardClips).toBe(false);
	});

	test("cuts exactly the quoted words", () => {
		const editor = open();
		expect(cutQuotes({ editor, quotes: [{ text: "the plant is green" }, { text: "good" }] })).toEqual({ words: 5, seconds: 3 });
		expect(readScript({ editor }).sentences.map(({ text: said }) => said).join(" ")).toBe("The plan is The plan works");
		editor.command.undo();
		expect(editor.command.canUndo()).toBe(false);
	});

	test("asks which one when it is said more than once", () => {
		const editor = open();
		expect(() => cutQuotes({ editor, quotes: [{ text: "the plan" }] })).toThrow("said 2 times: at 0.1, 4.6 s");
		cutQuotes({ editor, quotes: [{ text: "the plan", at: 5 }] });
		expect(readScript({ editor }).sentences.at(-1)?.text).toBe("works");
		expect(() => cutQuotes({ editor, quotes: [{ text: "the plane" }] })).toThrow("not said on the timeline");
	});

	test("corrects a word everywhere, or only once, in one step", () => {
		const editor = open();
		expect(correctQuote({ editor, quote: { text: "plan" }, text: "plane" })).toBe(2);
		expect(script(editor)).toBe("The plane is good. The plant is  green. The plane works");
		editor.command.undo();
		expect(script(editor)).toBe("The plan is good. The plant is  green. The plan works");
		expect(correctQuote({ editor, quote: { text: "plan", at: 0 }, text: "plane" })).toBe(1);
		expect(script(editor)).toBe("The plane is good. The plant is  green. The plan works");
	});
});
