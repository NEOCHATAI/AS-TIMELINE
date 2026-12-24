import { describe, expect, test } from "bun:test";
import type { EditorCore } from "@/core";
import type { ElementRef } from "@/timeline";
import { closeGaps, lockTrack, nudgeClips, selectAfterPlayhead } from "../actions";
import { allTracks, refOf } from "../clips";
import { at, FPS, layout, openProject, scene, seconds, sound, title, video } from "./open-project";

const tracksOf = (editor: EditorCore) => editor.scenes.getActiveScene().tracks;
const refs = (editor: EditorCore, ...ids: string[]): ElementRef[] =>
	allTracks(tracksOf(editor)).flatMap((track) => track.elements.flatMap((element) => (ids.includes(element.id) ? [refOf({ track, element })] : [])));
const picked = (editor: EditorCore) => editor.selection.getSelectedElements().map(({ elementId }) => elementId).sort();

describe("selecting after the playhead", () => {
	const tracks = () =>
		scene({
			main: [video("a", 0, 4), video("b", 4, 4), video("c", 8, 4, { linkId: "one" })],
			text: [title("t", 3, 2), title("u", 9, 1)],
			audio: [sound("cs", 5, 4, { linkId: "one" })],
		});

	test("takes what starts there or later on all tracks, with what is linked to it", () => {
		const editor = openProject({ tracks: tracks() });
		selectAfterPlayhead({ editor, time: at(8) });
		expect(picked(editor)).toEqual(["c", "cs", "u"]);
		selectAfterPlayhead({ editor, time: at(4) });
		expect(picked(editor)).toEqual(["b", "c", "cs", "u"]);
		selectAfterPlayhead({ editor });
		expect(picked(editor)).toHaveLength(6);
		expect(editor.command.canUndo()).toBe(false);
	});

	test("or on one track, and never on a locked one", () => {
		const editor = openProject({ tracks: tracks() });
		selectAfterPlayhead({ editor, trackId: "titles", time: at(1) });
		expect(picked(editor)).toEqual(["t", "u"]);
		lockTrack({ editor, trackId: "titles", isLocked: true });
		selectAfterPlayhead({ editor, time: at(4) });
		expect(picked(editor)).toEqual(["b", "c", "cs"]);
		expect(() => selectAfterPlayhead({ editor, trackId: "titles", time: at(1) })).toThrow("on this track");
		expect(() => selectAfterPlayhead({ editor, time: at(30) })).toThrow("No clip starts after the playhead.");
	});
});

describe("nudging", () => {
	const open = () =>
		openProject({ tracks: scene({ main: [video("a", 0, 4), video("b", 5, 4), video("c", 9, 4)], text: [title("t", 1, 2)] }) });

	test("moves clips by whole frames, in one undo step", () => {
		const editor = open();
		expect(seconds(nudgeClips({ editor, frames: 10, clips: refs(editor, "t") }))).toBe(0.333);
		expect(layout(tracksOf(editor)).t).toEqual([1.333, 3.333]);
		nudgeClips({ editor, frames: -1, clips: refs(editor, "b", "c") });
		expect(layout(tracksOf(editor))).toMatchObject({ a: [0, 4], b: [4.967, 8.967], c: [8.967, 12.967] });
		editor.command.undo();
		editor.command.undo();
		expect(layout(tracksOf(editor))).toEqual({ a: [0, 4], b: [5, 9], c: [9, 13], t: [1, 3] });
		expect(editor.command.canUndo()).toBe(false);
	});

	test("stops at the next clip and at the beginning", () => {
		const editor = open();
		expect(seconds(nudgeClips({ editor, frames: -45, clips: refs(editor, "b", "t") }))).toBe(-1);
		expect(layout(tracksOf(editor))).toMatchObject({ b: [4, 8], t: [0, 2] });
		expect(() => nudgeClips({ editor, frames: -1, clips: refs(editor, "b") })).toThrow("no room");
		expect(() => nudgeClips({ editor, frames: -1, clips: refs(editor, "t") })).toThrow("no room");
	});

	test("the first clip of the main track stays at the beginning, also with others", () => {
		const editor = open();
		expect(() => nudgeClips({ editor, frames: 1, clips: refs(editor, "a", "t") })).toThrow("first clip of the main track");
		expect(() => nudgeClips({ editor, frames: 1 })).toThrow("Select the clips");
		expect(editor.command.canUndo()).toBe(false);
	});

	test("works at a frame rate that isn't whole", () => {
		const editor = open();
		const project = editor.project.getActive();
		editor.project.setActiveProject({ project: { ...project, settings: { ...project.settings, fps: { numerator: 30000, denominator: 1001 } } } });
		expect(nudgeClips({ editor, frames: 1, clips: refs(editor, "t") })).toBe(at(1001 / 30000));
		expect(FPS.numerator).toBe(30);
	});
});

describe("closing gaps", () => {
	test("moves clips up against each other, and keeps the start of the track", () => {
		const editor = openProject({
			tracks: scene({ main: [video("a", 0, 4)], text: [title("u", 8, 1), title("s", 2, 1), title("t", 4, 2), title("w", 9, 1)] }),
		});
		expect(closeGaps({ editor, trackId: "titles" })).toBe(2);
		expect(layout(tracksOf(editor))).toEqual({ a: [0, 4], s: [2, 3], t: [3, 5], u: [5, 6], w: [6, 7] });
		expect(() => closeGaps({ editor, trackId: "titles" })).toThrow("no gaps");
		expect(() => closeGaps({ editor, trackId: "main" })).toThrow("no gaps");
		editor.command.undo();
		expect(layout(tracksOf(editor))).toMatchObject({ s: [2, 3], t: [4, 6], u: [8, 9], w: [9, 10] });
	});

	test("linked sound keeps its place under the picture", () => {
		const editor = openProject({
			tracks: scene({
				main: [video("a", 0, 4, { linkId: "1" }), video("b", 6, 4, { linkId: "2" }), video("c", 12, 4, { linkId: "3" })],
				audio: [sound("as", 0, 4, { linkId: "1" }), sound("bs", 6, 4, { linkId: "2" }), sound("cs", 12.5, 3, { linkId: "3" })],
				text: [title("t", 7, 1)],
			}),
		});
		expect(closeGaps({ editor, trackId: "main" })).toBe(2);
		expect(layout(tracksOf(editor))).toEqual({ a: [0, 4], b: [4, 8], c: [8, 12], as: [0, 4], bs: [4, 8], cs: [8.5, 11.5], t: [7, 8] });
	});

	test("a gap stays as wide as linked sound needs it", () => {
		const tracks = scene({
			main: [video("a", 0, 4), video("b", 6, 4, { linkId: "2" }), video("c", 11, 4)],
			audio: [sound("music", 0, 5), sound("bs", 6, 4, { linkId: "2" })],
		});
		const editor = openProject({ tracks });
		expect(closeGaps({ editor, trackId: "main" })).toBe(1);
		expect(layout(tracksOf(editor))).toEqual({ a: [0, 4], b: [5, 9], c: [9, 13], music: [0, 5], bs: [5, 9] });
		expect(() => closeGaps({ editor, trackId: "main" })).toThrow("in the way");
	});

	test("a locked track says it is locked", () => {
		const editor = openProject({ tracks: scene({ main: [video("a", 0, 4)], text: [title("s", 2, 1), title("t", 4, 2)] }) });
		lockTrack({ editor, trackId: "titles", isLocked: true });
		expect(() => closeGaps({ editor, trackId: "titles" })).toThrow("locked");
		expect(layout(tracksOf(editor))).toMatchObject({ s: [2, 3], t: [4, 6] });
	});
});