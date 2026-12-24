import { describe, expect, test } from "bun:test";
import type { EditorCore } from "@/core";
import { getFileTimeAtClipTime } from "@/retime";
import type { RetimableElement, RetimeConfig, SceneTracks } from "@/timeline";
import { TICKS_PER_SECOND } from "@/wasm";
import { rollCut, slideClip, slipClip } from "../actions";
import { at, drift, elementsOf, layout, openProject, picture, scene, seconds, sound, title, video } from "./open-project";

const clip = (editor: EditorCore, id: string) =>
	elementsOf(editor.scenes.getActiveScene().tracks).find((element) => element.id === id) as RetimableElement;
const shown = (element: RetimableElement, clipSeconds: number) =>
	seconds(getFileTimeAtClipTime({ footage: element, clipTime: at(clipSeconds) }));
const on = (editor: EditorCore, elementId: string, trackId = "main") => ({ editor, trackId, elementId });
const places = (editor: EditorCore) => layout(editor.scenes.getActiveScene().tracks);
const open = (tracks: SceneTracks) => openProject({ tracks });

/** Slow at the start, fast from the second second of footage on. */
const ramp: RetimeConfig = {
	rate: 1,
	curve: [
		{ at: 1 * TICKS_PER_SECOND, rate: 0.5 },
		{ at: 3 * TICKS_PER_SECOND, rate: 2 },
	],
};

describe("slip", () => {
	test("shows another part of the file and leaves the clip where it is", () => {
		const editor = open(scene({ main: [video("a", 0, 4), video("b", 4, 4, { from: 10 })] }));
		expect(slipClip({ ...on(editor, "b"), delta: at(2) })).toBe(at(2));
		expect(places(editor)).toEqual({ a: [0, 4], b: [4, 8] });
		expect(shown(clip(editor, "b"), 0)).toBe(12);
		expect(drift(clip(editor, "b"))).toBe(0);
		editor.command.undo();
		expect(shown(clip(editor, "b"), 0)).toBe(10);
	});

	test("stops at both ends of the file", () => {
		const editor = open(scene({ main: [video("a", 0, 4, { from: 3, file: 10 })] }));
		expect(seconds(slipClip({ ...on(editor, "a"), delta: at(-50) }))).toBe(-3);
		expect(clip(editor, "a").trimStart).toBe(at(0));
		expect(seconds(slipClip({ ...on(editor, "a"), delta: at(50) }))).toBe(6);
		expect(clip(editor, "a").trimEnd).toBe(at(0));
		expect(() => slipClip({ ...on(editor, "a"), delta: at(1) })).toThrow("no more footage after");
	});

	test("moves through more footage when the clip plays faster", () => {
		const editor = open(scene({ main: [video("a", 0, 4, { from: 10, retime: { rate: 2 } })] }));
		slipClip({ ...on(editor, "a"), delta: at(1) });
		expect(shown(clip(editor, "a"), 0)).toBe(12);
		expect(clip(editor, "a").duration).toBe(at(4));
		expect(drift(clip(editor, "a"))).toBe(0);
	});

	test("goes on in the direction a backwards clip plays", () => {
		const editor = open(scene({ main: [video("a", 0, 4, { from: 10, retime: { rate: 1, reverse: true } })] }));
		const before = shown(clip(editor, "a"), 3);
		slipClip({ ...on(editor, "a"), delta: at(3) });
		// What came three seconds in now comes first, and it is earlier in the file than before.
		expect(shown(clip(editor, "a"), 0)).toBe(before);
		expect(shown(clip(editor, "a"), 0)).toBeLessThan(before + 3);
	});

	test("keeps a speed curve on its frames", () => {
		const editor = open(scene({ main: [video("a", 0, 4, { from: 10, retime: ramp })] }));
		const before = clip(editor, "a");
		slipClip({ ...on(editor, "a"), delta: at(1) });
		const after = clip(editor, "a");
		for (const time of [0, 0.7, 1.5, 3]) expect(shown(after, time)).toBeCloseTo(shown(before, time + 1), 3);
		expect(after.duration).toBe(before.duration);
		expect(drift(after)).toBeLessThanOrEqual(1);
	});

	test("a curved clip stops at the ends of its file as well", () => {
		const editor = open(scene({ main: [video("a", 0, 4, { from: 2, file: 12, retime: ramp })] }));
		slipClip({ ...on(editor, "a"), delta: at(-60) });
		expect(clip(editor, "a").trimStart).toBeLessThanOrEqual(1);
		slipClip({ ...on(editor, "a"), delta: at(60) });
		expect(clip(editor, "a").trimEnd).toBeLessThanOrEqual(2);
		expect(drift(clip(editor, "a"))).toBeLessThanOrEqual(2);
		expect(clip(editor, "a").duration).toBe(at(4));
	});

	test("works on sound, and says why it can't work on a title", () => {
		const editor = open(scene({ main: [video("a", 0, 4)], text: [title("t", 0, 2)], audio: [sound("s", 1, 3)] }));
		slipClip({ ...on(editor, "s", "sound"), delta: at(5) });
		expect(shown(clip(editor, "s"), 0)).toBe(5);
		expect(() => slipClip({ ...on(editor, "t", "titles"), delta: at(1) })).toThrow("no footage");
		expect(() => slipClip({ ...on(editor, "gone"), delta: at(1) })).toThrow("isn't on the timeline");
	});
});

describe("roll", () => {
	test("moves the cut and nothing else", () => {
		const editor = open(scene({ main: [video("a", 0, 4), video("b", 4, 4, { from: 10 }), video("c", 8, 4)] }));
		expect(rollCut({ ...on(editor, "a"), edge: "end", delta: at(1) })).toBe(at(1));
		expect(places(editor)).toEqual({ a: [0, 5], b: [5, 8], c: [8, 12] });
		expect(shown(clip(editor, "b"), 0)).toBe(11);
		rollCut({ ...on(editor, "b"), edge: "start", delta: at(-3) });
		expect(places(editor)).toEqual({ a: [0, 2], b: [2, 8], c: [8, 12] });
		expect(shown(clip(editor, "b"), 0)).toBe(8);
		editor.command.undo();
		editor.command.undo();
		expect(places(editor)).toEqual({ a: [0, 4], b: [4, 8], c: [8, 12] });
	});

	test("never closes the room it makes, also with ripple editing on", () => {
		const editor = open(scene({ main: [video("a", 0, 4), video("b", 4, 4, { from: 10 }), video("c", 8, 4)] }));
		editor.command.isRippleEnabled = true;
		rollCut({ ...on(editor, "a"), edge: "end", delta: at(-2) });
		expect(places(editor)).toEqual({ a: [0, 2], b: [2, 8], c: [8, 12] });
	});

	test("both clips stop where the first one of them runs out", () => {
		const editor = open(scene({ main: [video("a", 0, 4, { file: 4.55 }), video("b", 4, 4, { from: 0.32 })] }));
		rollCut({ ...on(editor, "a"), edge: "end", delta: at(3) });
		const [a, b] = [clip(editor, "a"), clip(editor, "b")];
		expect(a.startTime + a.duration).toBe(b.startTime);
		expect(a.trimEnd).toBe(at(0));
		rollCut({ ...on(editor, "a"), edge: "end", delta: at(-3) });
		const [c, d] = [clip(editor, "a"), clip(editor, "b")];
		expect(c.startTime + c.duration).toBe(d.startTime);
		expect(d.trimStart).toBeLessThan(at(1 / 30));
		expect(d.startTime + d.duration).toBe(at(8));
	});

	test("leaves at least a frame of both clips", () => {
		const editor = open(scene({ main: [video("a", 0, 1), video("b", 1, 1, { from: 10 })] }));
		rollCut({ ...on(editor, "a"), edge: "end", delta: at(5) });
		expect(clip(editor, "b").duration).toBe(at(1 / 30));
		expect(places(editor).b[1]).toBe(2);
	});

	test("is exact between a fast clip and a ramped one", () => {
		const editor = open(
			scene({ main: [video("a", 0, 4, { retime: { rate: 1.7 } }), video("b", 4, 4, { from: 10, retime: ramp })] }),
		);
		const before = clip(editor, "b");
		rollCut({ ...on(editor, "a"), edge: "end", delta: at(1) });
		const [a, b] = [clip(editor, "a"), clip(editor, "b")];
		expect(a.startTime + a.duration).toBe(b.startTime);
		expect(drift(a)).toBeLessThanOrEqual(1);
		expect(drift(b)).toBeLessThanOrEqual(1);
		expect(shown(b, 1)).toBeCloseTo(shown(before, 2), 3);
	});

	test("needs a clip on the other side", () => {
		const editor = open(scene({ main: [video("a", 0, 4), video("b", 6, 4)] }));
		expect(() => rollCut({ ...on(editor, "a"), edge: "end", delta: at(1) })).toThrow("No clip touches the end");
		expect(() => rollCut({ ...on(editor, "a"), edge: "start", delta: at(1) })).toThrow("No clip touches the start");
	});
});

describe("slide", () => {
	test("moves a clip and trims the ones it touches", () => {
		const editor = open(scene({ main: [video("a", 0, 4), video("b", 4, 2, { from: 20 }), video("c", 6, 4, { from: 10 })] }));
		slideClip({ ...on(editor, "b"), delta: at(1) });
		expect(places(editor)).toEqual({ a: [0, 5], b: [5, 7], c: [7, 10] });
		expect(shown(clip(editor, "b"), 0)).toBe(20);
		expect(shown(clip(editor, "c"), 0)).toBe(11);
		editor.command.undo();
		slideClip({ ...on(editor, "b"), delta: at(-2) });
		expect(places(editor)).toEqual({ a: [0, 2], b: [2, 4], c: [4, 10] });
		expect(shown(clip(editor, "c"), 0)).toBe(8);
	});

	test("stops when a neighbour has nothing left", () => {
		const editor = open(scene({ main: [video("a", 0, 4, { file: 5 }), video("b", 4, 2), video("c", 6, 4, { from: 0.5 })] }));
		expect(seconds(slideClip({ ...on(editor, "b"), delta: at(3) }))).toBe(1);
		expect(() => slideClip({ ...on(editor, "b"), delta: at(1) })).toThrow("can't slide");
	});

	test("uses up a gap where there is no neighbour to trim", () => {
		const editor = open(scene({ main: [video("a", 0, 10)], text: [title("s", 0, 2), title("t", 3, 2), title("u", 5, 2)] }));
		expect(seconds(slideClip({ ...on(editor, "t", "titles"), delta: at(-5) }))).toBe(-1);
		expect(places(editor)).toMatchObject({ s: [0, 2], t: [2, 4], u: [4, 7] });
	});

	test("a clip alone on its track stops at the beginning", () => {
		const editor = open(scene({ main: [video("a", 0, 10)], text: [title("t", 3, 2)] }));
		expect(seconds(slideClip({ ...on(editor, "t", "titles"), delta: at(-9) }))).toBe(-3);
		expect(seconds(slideClip({ ...on(editor, "t", "titles"), delta: at(9) }))).toBe(9);
	});

	test("the first clip of the main track stays at the start", () => {
		const editor = open(scene({ main: [video("a", 0, 4), video("b", 4, 4, { from: 10 })] }));
		expect(() => slideClip({ ...on(editor, "a"), delta: at(1) })).toThrow("can't slide");
		expect(editor.command.canUndo()).toBe(false);
	});

	test("photos grow without a limit", () => {
		const editor = open(scene({ main: [picture("p", 0, 1), video("b", 1, 2), picture("q", 3, 20)] }));
		expect(seconds(slideClip({ ...on(editor, "b"), delta: at(12) }))).toBe(12);
		expect(places(editor)).toEqual({ p: [0, 13], b: [13, 15], q: [15, 23] });
	});
});