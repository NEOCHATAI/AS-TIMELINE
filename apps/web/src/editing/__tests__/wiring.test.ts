import { beforeEach, describe, expect, test } from "bun:test";
import { applyCuts } from "@/audio-fx/apply-cuts";
import type { EditorCore } from "@/core";
import { cutRange } from "@/range/cut-range";
import { openGap } from "@/source-viewer/place-clip";
import type { SceneTracks } from "@/timeline";
import { clipsAt } from "@/timeline/edit-targets";
import { canPlaceTimeSpansOnTrack } from "@/timeline/placement/overlap";
import { lockTrack } from "../actions";
import { at, elementsOf, layout, openProject, scene, sound, video } from "./open-project";

/** Which clips go together, by where they start. */
const groups = (tracks: SceneTracks) => {
	const byLink = new Map<string | undefined, number[]>();
	for (const { linkId, startTime } of elementsOf(tracks)) byLink.set(linkId, [...(byLink.get(linkId) ?? []), startTime / at(1)]);
	return [...byLink.values()].toSorted((a, b) => a[0] - b[0]);
};
const pair = () => scene({ main: [video("a", 0, 10, { linkId: "x" })], audio: [sound("s", 0, 10, { linkId: "x" })] });

describe("cuts keep each piece with its own sound", () => {
	test("a marked part that is cut out", () => {
		expect(groups(cutRange({ tracks: pair(), range: { start: at(2), end: at(4) }, closeGap: true }))).toEqual([[0, 0], [2, 2]]);
		expect(groups(cutRange({ tracks: pair(), range: { start: at(2), end: at(4) }, closeGap: false }))).toEqual([[0, 0], [4, 4]]);
	});

	test("a clip that is put in between", () => {
		expect(groups(openGap({ tracks: pair(), at: at(3), length: at(5) }))).toEqual([[0, 0], [8, 8]]);
	});

	test("silences, several at once", () => {
		const ranges = [{ start: at(2), end: at(3) }, { start: at(5), end: at(6) }, { start: at(8), end: at(9) }];
		const tracks = applyCuts({ tracks: pair(), cuts: new Map([["a", ranges], ["s", ranges]]) });
		expect(groups(tracks)).toEqual([[0, 0], [2, 2], [4, 4], [6, 6]]);
	});

	test("clips that aren't linked stay that way", () => {
		const tracks = scene({ main: [video("a", 0, 10)], audio: [sound("s", 0, 10)] });
		const after = cutRange({ tracks, range: { start: at(2), end: at(4) }, closeGap: true });
		expect(elementsOf(after).every(({ linkId }) => linkId === undefined)).toBe(true);
	});
});

describe("locked tracks in the rest of the editor", () => {
	let editor: EditorCore;
	const tracks = () => editor.scenes.getActiveScene().tracks;
	beforeEach(() => {
		editor = openProject({ tracks: scene({ main: [video("a", 0, 4)], video: [video("o", 1, 4)], audio: [sound("s", 0, 8)] }) });
	});

	test("a change that is dragged on screen doesn't stay, the rest of it does", () => {
		lockTrack({ editor, trackId: "over" });
		const move = (elementId: string, trackId: string) => ({ trackId, elementId, updates: { params: { opacity: 0.5 } } });
		editor.timeline.previewElements({ updates: [move("o", "over")] });
		editor.timeline.commitPreview();
		expect(elementsOf(tracks()).find(({ id }) => id === "o")?.params.opacity).toBeUndefined();
		expect(editor.timeline.getPreviewTracks()).toBe(tracks());
		editor.timeline.previewElements({ updates: [move("o", "over"), move("a", "main")] });
		editor.timeline.commitPreview();
		expect(elementsOf(tracks()).map(({ id, params }) => [id, params.opacity])).toContainEqual(["a", 0.5]);
		expect(elementsOf(tracks()).find(({ id }) => id === "o")?.params.opacity).toBeUndefined();
	});

	test("a refused change leaves nothing in the history", () => {
		lockTrack({ editor, trackId: "over" });
		const before = layout(tracks());
		expect(() => editor.timeline.deleteElements({ elements: [{ trackId: "over", elementId: "o" }] })).toThrow(/locked/);
		expect(layout(tracks())).toEqual(before);
		editor.command.undo();
		expect(editor.command.canUndo()).toBe(false);
		expect(tracks().overlay[0].locked).toBeUndefined();
	});

	test("nothing is split, placed or cut there", () => {
		lockTrack({ editor, trackId: "main" });
		expect(clipsAt({ tracks: tracks(), time: at(2) }).map(({ elementId }) => elementId)).toEqual(["o", "s"]);
		expect(canPlaceTimeSpansOnTrack({ track: tracks().main, timeSpans: [{ startTime: at(20), duration: at(1) }] })).toBe(false);
		const cut = applyCuts({ tracks: tracks(), cuts: new Map([["a", [{ start: at(1), end: at(2) }]], ["s", [{ start: at(1), end: at(2) }]]]) });
		expect(cut.main).toBe(tracks().main);
		expect(cut.audio[0].elements).toHaveLength(2);
	});
});
