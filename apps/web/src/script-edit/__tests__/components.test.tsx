import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Captions } from "@/subtitles/components/assets-view";
import { cutWords, getScriptWords } from "../actions";
import { FillerList } from "../components/filler-list";
import { MARK, ScriptParagraph } from "../components/script-paragraph";
import { ScriptView } from "../components/script-view";
import type { Script } from "../components/use-script";
import { asset, openProject, sound, speech, timeline, video } from "./open-project";

const talk = speech({ text: "one two three _ five um six" });
const files = [asset("talk", "video", { duration: 3.5 }), asset("music", "audio", { duration: 3.5 })];
const open = (transcripts = { talk }) => openProject({ tracks: timeline({ main: [video("a", 0, 3.5)] }), assets: files, transcripts });
const read = (html: string) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const options = (html: string) => html.match(/role="option"/g)?.length ?? 0;

describe("the script on screen", () => {
	test("shows every word, and strikes through what was cut", () => {
		const editor = open();
		const before = renderToStaticMarkup(<ScriptView />);
		expect(read(before)).toContain("0:00one two three um? five um six");
		expect(options(before)).toBe(7);
		expect(before).not.toContain('data-cut="true"');
		cutWords({ editor, keys: [getScriptWords({ editor })[1].key] });
		const after = renderToStaticMarkup(<ScriptView />);
		expect(options(after)).toBe(7);
		expect(after.match(/data-cut="true"/g)).toHaveLength(1);
		expect(after).toContain('aria-label="two, cut"');
	});

	test("starts with the language and one button", () => {
		openProject({ tracks: timeline({ main: [video("a", 0, 3)] }), assets: files });
		const html = renderToStaticMarkup(<ScriptView />);
		expect(read(html)).toContain("Make the script");
		expect(html).toContain('aria-label="Language"');
	});

	test("says what to do on an empty timeline", () => {
		openProject({ tracks: timeline({}), assets: files });
		expect(read(renderToStaticMarkup(<ScriptView />))).toContain("Add a clip with someone talking");
	});

	test("tells when a new clip has no text yet", () => {
		openProject({ tracks: timeline({ main: [video("a", 0, 3.5)], sounds: [sound("m", 0, 3)] }), assets: files, transcripts: { talk } });
		expect(read(renderToStaticMarkup(<ScriptView />))).toContain("Some clips have no text yet.Listen");
	});

	test("offers to listen again when no words were heard", () => {
		open({ talk: { language: "en", words: [], heard: [[0, 3.5]] } });
		expect(read(renderToStaticMarkup(<ScriptView />))).toContain("No words were heard.Listen again");
	});

	test("marks what is selected and found", () => {
		const editor = open();
		const words = getScriptWords({ editor }).slice(0, 3);
		const html = renderToStaticMarkup(<ScriptParagraph words={words} marks={MARK.selected + MARK.found + MARK.none} editing={words[2].key} onSpell={() => {}} />);
		expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
		expect(html).toContain('aria-label="Correct the word three"');
		expect(html).toContain('value="three"');
	});
});

test("filler words are listed with what is around them, the doubtful ones not ticked", () => {
	const editor = open();
	const script: Script = { words: getScriptWords({ editor }), isUnheard: false, isStarted: true, languageOf: () => "en" };
	const html = renderToStaticMarkup(<FillerList script={script} />);
	expect(read(html)).toContain("one two three um? five um six");
	expect(read(html)).toContain("Maybe: a sound without a word");
	expect(read(html)).toContain("Cut 1 from the video");
	expect(html).toContain('aria-label="Listen to um at 0:02"');
});

test("captions can be made from a script that is there", () => {
	open();
	expect(read(renderToStaticMarkup(<Captions />))).toContain("Make captions from the script");
	openProject({ tracks: timeline({ main: [video("a", 0, 3)] }), assets: files });
	expect(read(renderToStaticMarkup(<Captions />))).not.toContain("Make captions from the script");
});
