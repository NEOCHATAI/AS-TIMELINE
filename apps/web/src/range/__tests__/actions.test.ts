import { beforeEach, describe, expect, test } from "bun:test";
import type { EditorCore } from "@/core";
import type { SceneTracks, TextElement } from "@/timeline";
import { clearMarks, extractMarked, getMarkedRange, getMarks, liftMarked, markIn, markOut, markRange } from "../actions";
import { at, emptyTracks, openProject, seconds } from "./open-project";

const title = (id: string, start: number, length: number): TextElement => ({
	id,
	type: "text",
	name: id,
	startTime: at(start),
	duration: at(length),
	trimStart: at(0),
	trimEnd: at(0),
	params: {},
});

const tracks: SceneTracks = {
	...emptyTracks,
	overlay: [
		{ id: "titles", name: "Text", type: "text", hidden: false, elements: [title("a", 0, 4), title("b", 4, 4), title("c", 10, 2)] },
		{ id: "more", name: "Text", type: "text", hidden: false, elements: [title("d", 5, 1)] },
	],
};

let editor: EditorCore;
beforeEach(() => {
	editor = openProject({ tracks, bookmarks: [{ time: at(5) }, { time: at(10) }] });
});

const clips = () =>
	Object.fromEntries(
		editor.scenes.getActiveScene().tracks.overlay.map((track) => [
			track.id,
			track.elements.map((element) => [seconds(element.startTime), seconds(element.startTime + element.duration)]),
		]),
	);
const range = () => {
	const marked = getMarkedRange({ editor });
	return marked && [seconds(marked.start), seconds(marked.end)];
};

describe("marks", () => {
	test("are set at the playhead, one undo step each, and are part of the project", () => {
		editor.playback.seek({ time: at(2) });
		markIn({ editor });
		editor.playback.seek({ time: at(6) });
		markOut({ editor });
		expect(range()).toEqual([2, 6]);
		expect(JSON.parse(JSON.stringify(editor.project.getActive().settings.marks))).toEqual({ scene: { in: at(2), out: at(6) } });
		editor.command.undo();
		expect(getMarks({ editor })).toEqual({ in: at(2) });
		editor.command.undo();
		expect(range()).toBeNull();
		expect(editor.command.canUndo()).toBe(false);
		editor.command.redo();
		editor.command.redo();
		expect(range()).toEqual([2, 6]);
	});

	test("sit on frames, and the last frame means the end", () => {
		markIn({ editor, time: at(1.01) });
		editor.playback.seek({ time: editor.timeline.getLastFrameTime() });
		markOut({ editor });
		expect(range()).toEqual([1, 12]);
	});

	test("can be set and cleared together", () => {
		markRange({ editor, start: at(3), end: at(5) });
		expect(range()).toEqual([3, 5]);
		clearMarks({ editor });
		expect(range()).toBeNull();
		editor.command.undo();
		expect(range()).toEqual([3, 5]);
	});

	test("setting the same mark again is no undo step", () => {
		clearMarks({ editor });
		expect(editor.command.canUndo()).toBe(false);
		markIn({ editor, time: at(2) });
		markIn({ editor, time: at(2) });
		editor.command.undo();
		expect(editor.command.canUndo()).toBe(false);
	});

	test("say what to do when they can't be set", () => {
		expect(() => markOut({ editor, time: at(0) })).toThrow("Move the playhead");
		expect(() => markRange({ editor, start: at(5), end: at(5) })).toThrow("end after it starts");
		expect(() => markRange({ editor, start: at(20), end: at(25) })).toThrow("start inside");
		expect(() => liftMarked({ editor })).toThrow("Mark a part");
		const empty = openProject();
		expect(() => markIn({ editor: empty })).toThrow("Add something");
	});

	test("belong to their own timeline", () => {
		markRange({ editor, start: at(3), end: at(5) });
		const [scene] = editor.scenes.getScenes();
		editor.scenes.setScenes({ scenes: [scene, { ...scene, id: "other", isMain: false }] });
		editor.scenes.show({ sceneId: "other" });
		expect(range()).toBeNull();
		markIn({ editor, time: at(1) });
		editor.scenes.show({ sceneId: "scene" });
		expect(range()).toEqual([3, 5]);
	});
});

describe("deleting the marked part", () => {
	beforeEach(() => markRange({ editor, start: at(3), end: at(6) }));

	test("lift leaves the gap, in one undo step", () => {
		liftMarked({ editor });
		expect(clips()).toEqual({ titles: [[0, 3], [6, 8], [10, 12]] });
		expect(range()).toBeNull();
		expect(seconds(editor.playback.getCurrentTime())).toBe(3);
		expect(editor.scenes.getActiveScene().bookmarks).toHaveLength(2);
		editor.command.undo();
		expect(clips()).toEqual({ titles: [[0, 4], [4, 8], [10, 12]], more: [[5, 6]] });
		expect(range()).toEqual([3, 6]);
	});

	test("extract closes it and moves the markers, also with ripple editing on", () => {
		editor.command.isRippleEnabled = true;
		extractMarked({ editor });
		expect(clips()).toEqual({ titles: [[0, 3], [3, 5], [7, 9]] });
		expect(editor.scenes.getActiveScene().bookmarks).toEqual([{ time: at(7) }]);
		editor.command.undo();
		expect(clips()).toEqual({ titles: [[0, 4], [4, 8], [10, 12]], more: [[5, 6]] });
		expect(editor.scenes.getActiveScene().bookmarks).toHaveLength(2);
		editor.command.redo();
		expect(clips()).toEqual({ titles: [[0, 3], [3, 5], [7, 9]] });
		editor.command.isRippleEnabled = false;
	});

	test("deleted clips are no longer selected", () => {
		const both = [
			{ trackId: "more", elementId: "d" },
			{ trackId: "titles", elementId: "c" },
		];
		editor.selection.setSelectedElements({ elements: both });
		extractMarked({ editor });
		expect(editor.selection.getSelectedElements()).toEqual([both[1]]);
		editor.command.undo();
		expect(editor.selection.getSelectedElements()).toEqual(both);
	});

	test("an empty part has nothing to lift, but its gap can be closed", () => {
		markRange({ editor, start: at(8), end: at(10) });
		expect(() => liftMarked({ editor })).toThrow("no clips");
		extractMarked({ editor });
		expect(clips().titles).toEqual([[0, 4], [4, 8], [8, 10]]);
	});
});
