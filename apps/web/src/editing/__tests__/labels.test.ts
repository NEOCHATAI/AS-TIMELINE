import { expect, test } from "bun:test";
import type { TimelineElement } from "@/timeline";
import { labelClips, lockTrack } from "../actions";
import { COLOR_LABELS, labelColor } from "../labels";
import { at, elementsOf, layout, openProject, scene, title, video } from "./open-project";

const open = () => openProject({ tracks: scene({ main: [video("a", 0, 4), video("b", 4, 4)], text: [title("t", 1, 2)] }) });
const labels = (elements: TimelineElement[]) => Object.fromEntries(elements.map(({ id, colorLabel }) => [id, colorLabel]));
const onMain = (...ids: string[]) => ids.map((elementId) => ({ trackId: "main", elementId }));

test("clips get a label, change it and lose it, each as one undo step", () => {
	const editor = open();
	const shown = () => labels(elementsOf(editor.scenes.getActiveScene().tracks));
	const before = layout(editor.scenes.getActiveScene().tracks);
	expect(labelClips({ editor, label: "red", clips: onMain("a", "b") })).toBe(2);
	expect(labelClips({ editor, label: "blue", clips: onMain("a") })).toBe(1);
	expect(shown()).toEqual({ a: "blue", b: "red", t: undefined });
	expect(labelClips({ editor, label: null, clips: onMain("a", "b") })).toBe(2);
	expect(shown()).toEqual({ a: undefined, b: undefined, t: undefined });
	editor.command.undo();
	editor.command.undo();
	expect(shown()).toEqual({ a: "red", b: "red", t: undefined });
	expect(layout(editor.scenes.getActiveScene().tracks)).toEqual(before);
});

test("the same label again is not a change", () => {
	const editor = open();
	expect(labelClips({ editor, label: null, clips: onMain("a") })).toBe(0);
	expect(editor.command.canUndo()).toBe(false);
});

test("a cut and a copy keep the label", () => {
	const editor = open();
	labelClips({ editor, label: "green", clips: onMain("a") });
	editor.timeline.splitElements({ elements: onMain("a"), splitTime: at(2) });
	editor.timeline.duplicateElements({ elements: onMain("a") });
	const green = elementsOf(editor.scenes.getActiveScene().tracks).filter(({ colorLabel }) => colorLabel === "green");
	expect(green).toHaveLength(3);
});

test("says what is wrong", () => {
	const editor = open();
	expect(() => labelClips({ editor, label: "mauve", clips: onMain("a") })).toThrow('no label "mauve"');
	expect(() => labelClips({ editor, label: "red" })).toThrow("Select the clips");
	lockTrack({ editor, trackId: "main", isLocked: true });
	expect(() => labelClips({ editor, label: "red", clips: onMain("a") })).toThrow("locked");
});

test("white names are readable on all eight", () => {
	const light = (color: string) => {
		const [r, g, b] = [1, 3, 5].map((index) => {
			const value = Number.parseInt(color.slice(index, index + 2), 16) / 255;
			return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	expect(COLOR_LABELS).toHaveLength(8);
	for (const { id, color } of COLOR_LABELS) {
		expect([id, 1.05 / (light(color) + 0.05) >= 4.5]).toEqual([id, true]);
	}
	expect(labelColor("mauve")).toBeUndefined();
	expect(labelColor(undefined)).toBeUndefined();
});