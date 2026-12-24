import { describe, expect, test } from "bun:test";
import type { TranscriptionLanguage } from "@/transcription/types";
import { cutFillers, getScriptWords, listFillers } from "../actions";
import { findFillers } from "../fillers";
import { scriptWords } from "../timeline-words";
import { asset, FRAME, openProject, places, s, seconds, speech, timeline, video } from "./open-project";

const heard = (text: string) =>
	scriptWords({
		tracks: timeline({ main: [video("a", 0, text.split(" ").length / 2)] }),
		mediaAssets: [asset("talk", "video")],
		transcripts: { talk: speech({ text }) },
		ticksPerFrame: FRAME,
	});
const find = (text: string, more: { language?: TranscriptionLanguage; withPhrases?: boolean } = {}) =>
	findFillers({ words: heard(text), language: "en", ...more }).map(({ kind, text: said, isMaybe }) => `${kind}${isMaybe ? "?" : ""}:${said}`);

describe("filler words", () => {
	test("are found however they are spelled", () => {
		expect(find("Um, so uh I erm think Uhh hmm it works mm-hmm")).toEqual(["um:Um,", "um:uh", "um:erm", "um:Uhh", "um:hmm"]);
	});

	test("are not words that look like them", () => {
		expect(find("Her umbrella and the ham are here, uh-huh")).toEqual([]);
		expect(find("er ist um acht hier ähm ja", { language: "de" })).toEqual(["um:ähm"]);
		expect(find("um homem e uma mulher hum", { language: "pt" })).toEqual(["um:hum"]);
	});

	test("say what is around them", () => {
		const [um] = findFillers({ words: heard("this is where we um start with the first part") });
		expect(um).toMatchObject({ before: "this is where we", after: "start with the first" });
		expect([um.start, um.end].map(seconds)).toEqual([2.1, 2.4]);
	});

	test("include words said again, once for the whole stutter", () => {
		expect(find("I I I think the the plan works")).toEqual(["repeat:I I", "repeat:the"]);
		expect(find("I think I think we can and then and then go")).toEqual(["repeat:I think", "repeat:and then"]);
		expect(find("th- the end")).toEqual(["repeat:th-"]);
	});

	test("leave alone what is doubled on purpose, and doubt the rest", () => {
		expect(find("it was very very good no no no it is 20 20")).toEqual([]);
		expect(find("I know that that house is big")).toEqual(["repeat?:that"]);
		expect(find("We did it. We did it. Done")).toEqual(["repeat?:We did it."]);
	});

	test("include phrases only when asked", () => {
		const said = "It was, like, huge, you know, and I mean, I like it, sort of fun, you know what I mean";
		expect(find(said)).toEqual([]);
		expect(find(said, { withPhrases: true })).toEqual(["phrase:like,", "phrase:you know,", "phrase:I mean,", "phrase:sort of"]);
	});

	test("include sounds without a word, as a maybe", () => {
		const found = findFillers({ words: heard("so _ today we start") });
		expect(found).toMatchObject([{ kind: "sound", isMaybe: true, text: "", before: "so", after: "today we start" }]);
	});
});

describe("cutting filler words", () => {
	const talk = speech({ text: "Um, so _ today the the plan is uh ready" });
	const open = () => openProject({ tracks: timeline({ main: [video("a", 0, 5)] }), transcripts: { talk } });
	const script = (editor: ReturnType<typeof open>) => getScriptWords({ editor }).filter(({ isCut }) => !isCut).map(({ text }) => text || "_").join(" ");

	test("cuts the sure ones in one step", () => {
		const editor = open();
		expect(cutFillers({ editor })).toEqual({ fillers: 3, words: 3, seconds: 1.5 });
		expect(script(editor)).toBe("so _ today the plan is ready");
		expect(places(editor.scenes.getActiveScene().tracks.main.elements)).toEqual([[0, 1.5, 0.5], [1.5, 1.5, 2.5], [3, 0.5, 4.5]]);
		editor.command.undo();
		expect(script(editor)).toBe("Um, so _ today the the plan is uh ready");
		expect(editor.command.canUndo()).toBe(false);
	});

	test("cuts only the ones that were picked", () => {
		const editor = open();
		const sound = listFillers({ editor }).find(({ kind }) => kind === "sound");
		cutFillers({ editor, ids: [sound?.id ?? ""] });
		expect(script(editor)).toBe("Um, so today the the plan is uh ready");
		expect(() => cutFillers({ editor, ids: ["gone"] })).toThrow("not on the timeline any more");
	});

	test("doesn't take out what lies between two fillers in different clips", () => {
		const editor = openProject({
			tracks: timeline({ main: [video("a", 0, 1), video("b", 6, 1, { trimStart: s(3) })] }),
			transcripts: { talk: speech({ text: "so um _ _ _ _ uh yes" }) },
		});
		expect(cutFillers({ editor }).seconds).toBe(1);
		expect(places(editor.scenes.getActiveScene().tracks.main.elements)).toEqual([[0, 0.5, 0], [5.5, 0.5, 3.5]]);
	});
});
