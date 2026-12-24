import { describe, expect, test } from "bun:test";
import type { EditorCore } from "@/core";
import type { ElementRef, SceneTracks, TimelineElement } from "@/timeline";
import { freezeFrame, linkClips, lockTrack, rollCut, slideClip, slipClip, unlinkClips } from "../actions";
import { allTracks, refOf } from "../clips";
import { editedClips, inSync, withLinked } from "../links";
import { at, drift, elementsOf, layout, openProject, picture, scene, seconds, sound, title, video } from "./open-project";

const tracksOf = (editor: EditorCore) => editor.scenes.getActiveScene().tracks;
const refs = (tracks: SceneTracks, ...ids: string[]): ElementRef[] =>
	ids.map((id) => {
		for (const track of allTracks(tracks)) {
			const element = track.elements.find((clip) => clip.id === id);
			if (element) return refOf({ track, element });
		}
		throw new Error(id);
	});
const idsOf = (list: readonly ElementRef[]) => list.map(({ elementId }) => elementId).sort();
const clipOf = (editor: EditorCore, id: string): TimelineElement => {
	const element = elementsOf(tracksOf(editor)).find((clip) => clip.id === id);
	if (!element) throw new Error(id);
	return element;
};
/** The names of the clips that belong together, group by group, by where they start. */
const groups = (editor: EditorCore) => {
	const byLink = new Map<string, string[]>();
	for (const { linkId, name, startTime } of elementsOf(tracksOf(editor))) {
		if (linkId !== undefined) byLink.set(linkId, [...(byLink.get(linkId) ?? []), `${name}@${seconds(startTime)}`]);
	}
	return [...byLink.values()].map((names) => names.sort()).sort();
};

const L = { linkId: "one" };
const pair = () =>
	scene({
		main: [video("a", 0, 4, L), video("b", 4, 4, { from: 10, linkId: "two" }), video("c", 8, 4, { from: 10 })],
		text: [title("t", 1, 2)],
		audio: [sound("as", 0, 4, L), sound("bs", 4, 4, { linkId: "two" })],
	});

describe("linking", () => {
	test("puts clips in one group, and takes them out again, each as one undo step", () => {
		const editor = openProject({ tracks: pair() });
		editor.selection.setSelectedElements({ elements: refs(tracksOf(editor), "c", "t") });
		expect(idsOf(linkClips({ editor }))).toEqual(["c", "t"]);
		expect(groups(editor)).toEqual([["a@0", "as@0"], ["b@4", "bs@4"], ["c@8", "t@1"]]);
		expect(unlinkClips({ editor, clips: refs(tracksOf(editor), "c", "t") })).toBe(2);
		expect(groups(editor)).toEqual([["a@0", "as@0"], ["b@4", "bs@4"]]);
		editor.command.undo();
		expect(groups(editor)).toHaveLength(3);
		editor.command.undo();
		expect(groups(editor)).toHaveLength(2);
		expect(editor.command.canUndo()).toBe(false);
	});

	test("a clip that is linked already brings its group along", () => {
		const editor = openProject({ tracks: pair() });
		linkClips({ editor, clips: refs(tracksOf(editor), "a", "t") });
		expect(groups(editor)).toEqual([["a@0", "as@0", "t@1"], ["b@4", "bs@4"]]);
	});

	test("a video alone is linked with the sound that was taken out of it", () => {
		const tracks = scene({
			main: [video("v", 0, 4, { isSourceAudioEnabled: false }), video("w", 4, 4, { from: 4, isSourceAudioEnabled: false })],
			audio: [sound("music", 0, 3, { mediaId: "song" }), sound("vs", 3, 1), sound("ws", 4, 4)],
		});
		const editor = openProject({ tracks });
		expect(idsOf(linkClips({ editor, clips: refs(tracks, "w") }))).toEqual(["w", "ws"]);
		expect(idsOf(linkClips({ editor, clips: refs(tracks, "v") }))).toEqual(["v", "vs"]);
		expect(idsOf(editor.selection.getSelectedElements())).toEqual(["v", "vs"]);
	});

	test("says why it can't", () => {
		const editor = openProject({ tracks: pair() });
		expect(() => linkClips({ editor })).toThrow("Select two or more clips to link them.");
		expect(() => linkClips({ editor, clips: refs(tracksOf(editor), "c") })).toThrow("Select two or more");
		expect(() => linkClips({ editor, clips: refs(tracksOf(editor), "a") })).toThrow("linked already");
		expect(() => unlinkClips({ editor, clips: refs(tracksOf(editor), "c") })).toThrow("aren't linked");
		expect(editor.command.canUndo()).toBe(false);
	});

	test("clips on a locked track don't come along", () => {
		const editor = openProject({ tracks: pair() });
		expect(idsOf(withLinked({ tracks: tracksOf(editor), refs: refs(tracksOf(editor), "a") }))).toEqual(["a", "as"]);
		lockTrack({ editor, trackId: "sound", isLocked: true });
		expect(idsOf(withLinked({ tracks: tracksOf(editor), refs: refs(tracksOf(editor), "a") }))).toEqual(["a"]);
	});

	test("settings are about the picture when it is selected with its sound", () => {
		const tracks = pair();
		expect(idsOf(editedClips({ tracks, selected: refs(tracks, "a", "as") }))).toEqual(["a"]);
		expect(idsOf(editedClips({ tracks, selected: refs(tracks, "a", "b") }))).toEqual(["a", "b"]);
		expect(idsOf(editedClips({ tracks, selected: refs(tracks, "as") }))).toEqual(["as"]);
	});
});

describe("copies of linked clips", () => {
	test("belong together, not with the originals", () => {
		const editor = openProject({ tracks: pair() });
		editor.timeline.duplicateElements({ elements: refs(tracksOf(editor), "a", "as", "b") });
		const copies = groups(editor).filter((names) => names.some((name) => name.includes("copy")));
		expect(groups(editor)).toContainEqual(["a@0", "as@0"]);
		expect(copies).toEqual([["a (copy)@0", "as (copy)@0"], ["b (copy)@4"]]);
	});

	test("so do pasted ones, each time anew", () => {
		const editor = openProject({ tracks: pair() });
		editor.selection.setSelectedElements({ elements: refs(tracksOf(editor), "a", "as") });
		editor.clipboard.copy();
		editor.clipboard.paste({ time: at(20) });
		editor.clipboard.paste({ time: at(30) });
		expect(groups(editor)).toEqual([["a@0", "as@0"], ["a@20", "as@20"], ["a@30", "as@30"], ["b@4", "bs@4"]]);
	});
});

describe("cutting linked clips", () => {
	test("leaves two groups: before and after the cut", () => {
		const editor = openProject({ tracks: pair() });
		linkClips({ editor, clips: refs(tracksOf(editor), "a", "c") });
		editor.timeline.splitElements({ elements: refs(tracksOf(editor), "a", "as"), splitTime: at(3) });
		expect(groups(editor)).toEqual([["a@0", "as@0"], ["a@3", "as@3", "c@8"], ["b@4", "bs@4"]]);
		editor.command.undo();
		expect(groups(editor)).toEqual([["a@0", "as@0", "c@8"], ["b@4", "bs@4"]]);
	});

	test("keeps the link when only one side is left", () => {
		const editor = openProject({ tracks: pair() });
		editor.timeline.splitElements({ elements: refs(tracksOf(editor), "a", "as"), splitTime: at(3), retainSide: "right" });
		expect(groups(editor)).toEqual([["a@3", "as@3"], ["b@4", "bs@4"]]);
	});

	test("a freeze frame cuts the sound along and keeps the rest in sync", () => {
		const tracks = scene({
			main: [video("a", 0, 4, { isSourceAudioEnabled: false }), video("b", 4, 4)],
			text: [title("t", 1, 2)],
			audio: [sound("as", 0, 4), sound("bs", 4, 4)],
		});
		const editor = openProject({ tracks });
		linkClips({ editor, clips: refs(tracks, "a", "as", "t") });
		const still = freezeFrame({ editor, clip: refs(tracks, "a")[0], time: at(2) });
		const starts = elementsOf(tracksOf(editor)).map(({ name, startTime, duration }) => [name, seconds(startTime), seconds(duration)]);
		expect(starts.sort()).toEqual(
			[["a", 0, 2], ["Freeze frame", 2, 2], ["a", 4, 2], ["b", 6, 4], ["as", 0, 2], ["as", 4, 2], ["bs", 6, 4], ["t", 1, 4]].sort(),
		);
		expect(groups(editor)).toEqual([["a@0", "as@0", "t@1"], ["a@4", "as@4"]]);
		expect(clipOf(editor, still.elementId).linkId).toBeUndefined();
	});
});

describe("trims take linked clips along", () => {
	test("a slip moves the sound of the same file, not linked music", () => {
		const tracks = scene({
			main: [video("a", 0, 4, { from: 10, ...L, retime: { rate: 2 } })],
			audio: [{ ...sound("as", 0, 4, { ...L, retime: { rate: 2 } }), trimStart: at(10), trimEnd: at(42) }],
		});
		tracks.audio.push({ id: "music", name: "Music", type: "audio", muted: false, elements: [sound("song", 0, 9, { ...L, mediaId: "song" })] });
		expect(idsOf(inSync({ tracks, clips: refs(tracks, "a", "as", "song") }))).toEqual(["a", "as"]);
		const editor = openProject({ tracks });
		expect(seconds(slipClip({ editor, ...refs(tracks, "a")[0], delta: at(1) }))).toBe(1);
		expect(seconds(clipOf(editor, "a").trimStart)).toBe(12);
		expect(seconds(clipOf(editor, "as").trimStart)).toBe(12);
		expect(clipOf(editor, "song").trimStart).toBe(at(0));
		for (const id of ["a", "as"]) expect(drift(clipOf(editor, id) as Parameters<typeof drift>[0])).toBeLessThanOrEqual(1);
	});

	test("a slide moves both, with the neighbours of both", () => {
		const tracks = pair();
		const editor = openProject({ tracks });
		slideClip({ editor, ...refs(tracks, "b")[0], delta: at(1) });
		expect(layout(tracksOf(editor))).toMatchObject({ a: [0, 5], b: [5, 9], c: [9, 12], as: [0, 5], bs: [5, 9] });
	});

	test("a roll moves the cut in the sound too, and an end that has no neighbour", () => {
		const tracks = pair();
		const editor = openProject({ tracks });
		rollCut({ editor, ...refs(tracks, "a")[0], edge: "end", delta: at(1) });
		expect(layout(tracksOf(editor))).toMatchObject({ a: [0, 5], b: [5, 8], as: [0, 5], bs: [5, 8] });
		rollCut({ editor, ...refs(tracks, "b")[0], edge: "end", delta: at(-1) });
		expect(layout(tracksOf(editor))).toMatchObject({ b: [5, 7], c: [7, 12], bs: [5, 7] });
	});

	test("a linked clip that ends elsewhere is left alone by a roll", () => {
		const tracks = scene({ main: [video("a", 0, 4, L), video("b", 4, 4, { from: 10 })], text: [title("t", 1, 1, L)] });
		const editor = openProject({ tracks });
		rollCut({ editor, ...refs(tracks, "a")[0], edge: "end", delta: at(1) });
		expect(layout(tracksOf(editor))).toEqual({ a: [0, 5], b: [5, 8], t: [1, 2] });
	});
});

test("a replaced clip stays linked", async () => {
	const { withMedia } = await import("../replace");
	const next = withMedia({
		element: picture("p", 0, 4, L),
		asset: { id: "x", name: "x", type: "video", duration: 60, file: new File([], "x") } as Parameters<typeof withMedia>[0]["asset"],
		fps: { numerator: 30, denominator: 1 },
	});
	expect(next.linkId).toBe("one");
});