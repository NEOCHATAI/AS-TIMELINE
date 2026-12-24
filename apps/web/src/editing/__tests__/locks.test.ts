import { beforeEach, describe, expect, test } from "bun:test";
import { DeleteElementsCommand, RemoveTrackCommand } from "@/commands/timeline";
import type { EditorCore } from "@/core";
import type { ElementRef, SceneTracks } from "@/timeline";
import { freezeFrame, lockTrack, pasteSettings, slipClip } from "../actions";
import { allTracks } from "../clips";
import { keepLocked, openTracks } from "../locks";
import { at, layout, openProject, scene, sound, title, video } from "./open-project";

const project = () =>
	scene({
		main: [video("a", 0, 4, { from: 2 }), video("b", 4, 4)],
		video: [video("o", 1, 4, { from: 2 })],
		text: [title("t", 0, 3), title("u", 5, 2)],
		audio: [sound("s", 0, 8)],
	});
const START = { a: [0, 4], b: [4, 8], o: [1, 5], t: [0, 3], u: [5, 7], s: [0, 8] };

let editor: EditorCore;
const tracks = (): SceneTracks => editor.scenes.getActiveScene().tracks;
const refs = (...ids: string[]): ElementRef[] =>
	allTracks(tracks()).flatMap((track) => track.elements.filter(({ id }) => ids.includes(id)).map(({ id }) => ({ trackId: track.id, elementId: id })));
const steps = () => {
	let count = 0;
	for (; editor.command.canUndo(); count++) editor.command.undo();
	return count;
};

describe("locked tracks", () => {
	beforeEach(() => {
		editor = openProject({ tracks: project() });
	});

	test("locking lets go of the clips, and undo brings both back", () => {
		editor.selection.setSelectedElements({ elements: refs("a", "t") });
		expect(lockTrack({ editor, trackId: "main" })).toBe(true);
		expect(editor.selection.getSelectedElements()).toEqual(refs("t"));
		editor.selection.setSelectedElements({ elements: refs("a", "b", "o") });
		expect(editor.selection.getSelectedElements()).toEqual(refs("o"));
		expect(lockTrack({ editor, trackId: "main", isLocked: true })).toBe(true);
		editor.command.undo();
		expect(tracks().main.locked).toBeUndefined();
		expect(editor.selection.getSelectedElements()).toEqual(refs("a", "t"));
		expect(editor.command.canUndo()).toBe(false);
	});

	const edits: [string, () => void][] = [
		["delete", () => editor.command.execute({ command: new DeleteElementsCommand({ elements: refs("a") }) })],
		["ripple delete", () => editor.command.execute({ command: new DeleteElementsCommand({ elements: refs("a") }), ripple: true })],
		["split", () => void editor.timeline.splitElements({ elements: refs("a"), splitTime: at(2) })],
		["trim or move", () => editor.timeline.updateElements({ updates: [{ ...refs("b")[0], patch: { startTime: at(6) } }] })],
		["mute", () => editor.timeline.toggleElementsMuted({ elements: refs("a") })],
		["slip", () => void slipClip({ editor, ...refs("a")[0], delta: at(1) })],
		["freeze", () => void freezeFrame({ editor, clip: refs("a")[0], time: at(2) })],
		["remove the track", () => editor.command.execute({ command: new RemoveTrackCommand("over") })],
		["insert", () => void editor.timeline.insertElement({ element: { ...title("n", 3, 1), id: undefined } as never, placement: { mode: "explicit", trackId: "titles" } })],
	];
	for (const [name, edit] of edits) {
		test(`can't ${name}`, () => {
			for (const trackId of ["main", "over", "titles"]) lockTrack({ editor, trackId });
			expect(edit).toThrow("locked");
			expect(layout(tracks())).toEqual(START as never);
			expect(steps()).toBe(3);
		});
	}

	test("a clip can't go into or out of a locked track, and isn't lost on the way", () => {
		const move = (from: string, to: string, id: string) => () => {
			const moved = refs(id)[0];
			const all = tracks();
			const clip = allTracks(all).flatMap(({ elements }) => elements).find((element) => element.id === id);
			const change = (track: { id: string; elements: unknown[] }) => ({
				...track,
				elements: track.id === from ? track.elements.filter((element) => element !== clip) : track.id === to ? [...track.elements, clip] : track.elements,
			});
			expect(moved.trackId).toBe(from);
			return keepLocked({ before: all, after: { overlay: all.overlay.map(change), main: change(all.main), audio: all.audio } as SceneTracks });
		};
		lockTrack({ editor, trackId: "over" });
		expect(move("main", "over", "a")()).toBeNull();
		expect(move("over", "main", "o")()).toBeNull();
	});

	test("the rest of a change still happens", () => {
		lockTrack({ editor, trackId: "titles" });
		editor.command.execute({ command: new DeleteElementsCommand({ elements: refs("a", "t") }), ripple: true });
		expect(layout(tracks())).toEqual({ b: [0, 4], o: [1, 5], t: [0, 3], u: [5, 7], s: [0, 8] });
		editor.command.undo();
		expect(layout(tracks())).toEqual(START as never);
		editor.command.redo();
		expect(layout(tracks()).t).toEqual([0, 3]);
	});

	test("splitting everything leaves a locked track whole and unselected", () => {
		lockTrack({ editor, trackId: "sound" });
		editor.timeline.splitElements({ elements: refs("a", "s"), splitTime: at(2) });
		expect(layout(tracks()).s).toEqual([0, 8]);
		expect(editor.selection.getSelectedElements().map(({ trackId }) => trackId)).toEqual(["main"]);
	});

	test("hiding and muting the track stays possible, and so does unlocking", () => {
		lockTrack({ editor, trackId: "main" });
		editor.timeline.toggleTrackMute({ trackId: "main" });
		expect(tracks().main).toMatchObject({ muted: true, locked: true });
		expect(lockTrack({ editor, trackId: "main" })).toBe(false);
		editor.command.execute({ command: new DeleteElementsCommand({ elements: refs("a") }) });
		expect(layout(tracks()).a).toBeUndefined();
	});

	test("pasted settings skip locked clips, and a freeze takes the clip that is free", () => {
		editor.selection.setSelectedElements({ elements: refs("o") });
		editor.clipboard.copy();
		lockTrack({ editor, trackId: "main" });
		expect(() => pasteSettings({ editor, targets: refs("a"), groups: ["transform"] })).toThrow("locked");
		expect(freezeFrame({ editor, time: at(2) }).trackId).toBe("over");
	});

	test("only open tracks can be clicked or placed on", () => {
		expect(openTracks(tracks())).toBe(tracks());
		lockTrack({ editor, trackId: "main" });
		lockTrack({ editor, trackId: "titles" });
		const open = openTracks(tracks());
		expect(open.main.elements).toEqual([]);
		expect(open.overlay.map(({ id }) => id)).toEqual(["over"]);
	});
});