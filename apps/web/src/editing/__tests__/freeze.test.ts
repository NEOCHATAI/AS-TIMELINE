import { describe, expect, test } from "bun:test";
import type { EditorCore } from "@/core";
import { getFileTimeAtClipTime } from "@/retime";
import type { RetimeConfig, VideoElement } from "@/timeline";
import { freezeFrame } from "../actions";
import { isStill } from "../freeze";
import { at, drift, elementsOf, layout, openProject, scene, seconds, sound, title, video } from "./open-project";

const tracksOf = (editor: EditorCore) => editor.scenes.getActiveScene().tracks;
const clipsOf = (editor: EditorCore, trackId = "main") =>
	elementsOf(tracksOf(editor)).filter((clip) => tracksOf(editor).main.elements.includes(clip as VideoElement) === (trackId === "main")) as VideoElement[];
/** Where in its file a clip is at a moment of its own. */
const fileAt = (clip: VideoElement, clipTime: number) => seconds(getFileTimeAtClipTime({ footage: clip, clipTime: at(clipTime) }));
const places = (editor: EditorCore) => clipsOf(editor).map(({ startTime, duration }) => [seconds(startTime), seconds(startTime + duration)]);

describe("freeze frame", () => {
	test("cuts the clip, holds the picture and moves what follows", () => {
		const editor = openProject({ tracks: scene({ main: [video("a", 0, 4, { from: 3 }), video("b", 4, 2)], text: [title("t", 5, 1)] }) });
		const ref = freezeFrame({ editor, time: at(1.5) });
		expect(places(editor)).toEqual([[0, 1.5], [1.5, 3.5], [3.5, 6], [6, 8]]);
		const [left, still, right] = clipsOf(editor);
		expect(still.id).toBe(ref.elementId);
		expect(isStill(still.retime)).toBe(true);
		expect(still.isSourceAudioEnabled).toBe(false);
		expect(fileAt(still, 0)).toBe(4.5);
		expect(fileAt(left, 1.5)).toBe(4.5);
		expect(fileAt(right, 0)).toBe(4.5);
		for (const clip of [left, still, right]) expect(drift(clip)).toBe(0);
		expect(new Set([left.id, still.id, right.id]).size).toBe(3);
		expect(editor.selection.getSelectedElements()).toEqual([ref]);
		// Clips on other tracks stay.
		expect(layout(tracksOf(editor)).t).toEqual([5, 6]);
		editor.command.undo();
		expect(layout(tracksOf(editor))).toEqual({ a: [0, 4], b: [4, 6], t: [5, 6] });
		expect(editor.command.canUndo()).toBe(false);
	});

	const speeds: [string, RetimeConfig][] = [
		["twice the speed", { rate: 2 }],
		["backwards", { rate: 1, reverse: true }],
		["a ramp", { rate: 1, curve: [{ at: 0, rate: 1 }, { at: at(6), rate: 3 }] }],
		["a ramp, backwards", { rate: 1, reverse: true, curve: [{ at: 0, rate: 3 }, { at: at(6), rate: 0.5 }] }],
	];
	for (const [name, retime] of speeds) {
		test(`holds the picture that was at the playhead: ${name}`, () => {
			const clip = video("a", 0, 4, { from: 3, retime });
			const editor = openProject({ tracks: scene({ main: [clip] }) });
			const before = fileAt(clip, 1);
			freezeFrame({ editor, time: at(1) });
			const [left, still, right] = clipsOf(editor);
			expect(fileAt(still, 0)).toBeCloseTo(before, 2);
			expect(fileAt(right, 0)).toBeCloseTo(before, 2);
			expect(fileAt(right, 3)).toBeCloseTo(fileAt(clip, 4), 2);
			for (const part of [left, still, right]) expect(drift(part)).toBeLessThanOrEqual(2);
		});
	}

	test("at the first frame the still comes first and takes the transition", () => {
		const transitionIn = { type: "fade", duration: at(0.5) };
		const editor = openProject({ tracks: scene({ main: [video("a", 0, 2), video("b", 2, 2, { from: 7, transitionIn })] }) });
		freezeFrame({ editor, time: at(2), length: at(1) });
		expect(places(editor)).toEqual([[0, 2], [2, 3], [3, 5]]);
		const [, still, b] = clipsOf(editor);
		expect([still.transitionIn, b.id, b.transitionIn]).toEqual([transitionIn, "b", undefined]);
		expect(fileAt(still, 0)).toBe(7);
	});

	test("at the end it holds the last picture the clip shows, even where the file ends", () => {
		const editor = openProject({ tracks: scene({ main: [video("a", 0, 4, { from: 6, file: 10 }), video("b", 4, 1)] }) });
		freezeFrame({ editor, clip: { trackId: "main", elementId: "a" }, time: at(4) });
		expect(places(editor)).toEqual([[0, 4], [4, 6], [6, 7]]);
		const [a, still] = clipsOf(editor);
		expect(a.id).toBe("a");
		expect(fileAt(still, 0)).toBeGreaterThan(9.95);
		expect(still.trimEnd).toBeGreaterThanOrEqual(0);
		expect(drift(still)).toBe(0);
	});

	test("keyframes stop where they are and go on after it", () => {
		const key = (id: string, time: number, value: number) => ({ id, time: at(time), value, segmentToNext: "linear" as const, tangentMode: "flat" as const });
		const clip = video("a", 0, 4, {
			params: { "motion.in": "pop", "motion.out": "pop", "audio.fadeIn": 1 },
			effects: [{ id: "blur", type: "gaussian-blur", params: { amount: 0 }, enabled: true }],
			animations: {
				opacity: { keys: [key("1", 0, 0), key("2", 4, 1)] },
				"effects.blur.params.amount": { keys: [key("3", 0, 0), key("4", 4, 40)] },
			},
		});
		const editor = openProject({ tracks: scene({ main: [clip] }) });
		freezeFrame({ editor, time: at(1) });
		const [left, still, right] = clipsOf(editor);
		expect(still.animations).toBeUndefined();
		expect(still.params.opacity).toBeCloseTo(0.25, 3);
		expect(still.effects?.[0].params.amount).toBeCloseTo(10, 2);
		expect([left, still, right].map(({ params }) => [params["motion.in"], params["motion.out"]])).toEqual([["pop", "none"], ["none", "none"], ["none", "pop"]]);
		const keys = (right.animations?.opacity as { keys: { time: number; value: number }[] }).keys;
		expect(keys[0].time).toBe(0);
		expect(keys[0].value).toBeCloseTo(0.25, 3);
		expect(keys.at(-1)).toMatchObject({ time: at(3), value: 1 });
	});

	test("takes the selected clip first, then the main track", () => {
		const tracks = scene({ main: [video("a", 0, 4)], video: [video("o", 0, 4)], audio: [sound("s", 0, 4)] });
		let editor = openProject({ tracks });
		expect(freezeFrame({ editor, time: at(1) }).trackId).toBe("main");
		editor = openProject({ tracks });
		editor.selection.setSelectedElements({ elements: [{ trackId: "sound", elementId: "s" }, { trackId: "over", elementId: "o" }] });
		expect(freezeFrame({ editor, time: at(1) }).trackId).toBe("over");
		expect(layout(tracksOf(editor)).a).toEqual([0, 4]);
	});

	test("says why it can't", () => {
		const editor = openProject({ tracks: scene({ main: [video("a", 0, 1)], text: [title("t", 0, 5)] }) });
		expect(() => freezeFrame({ editor, time: at(3) })).toThrow("Put the playhead on a video clip");
		expect(() => freezeFrame({ editor, clip: { trackId: "titles", elementId: "t" }, time: at(1) })).toThrow("Only video clips");
		expect(() => freezeFrame({ editor, clip: { trackId: "main", elementId: "a" }, time: at(3) })).toThrow("outside the clip");
		expect(() => freezeFrame({ editor, time: at(0), length: at(0) })).toThrow("at least one frame");
		expect(editor.command.canUndo()).toBe(false);
	});
});