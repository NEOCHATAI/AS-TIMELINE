import { describe, expect, test } from "bun:test";
import type { ElementAnimations } from "@/animation/types";
import type { EditorCore } from "@/core";
import { registerDefaultEffects } from "@/effects/definitions";
import type { Effect } from "@/effects/types";
import type { TimelineElement, VideoElement } from "@/timeline";
import { mediaTime, ZERO_MEDIA_TIME } from "@/wasm";
import { copyGradeTo, gradeSameSource } from "../actions";
import { carryGrade, settingsAt, withSettings } from "../grade-effects";

registerDefaultEffects();

const effect = (id: string, type: string, params: Effect["params"] = {}): Effect => ({ id, type, enabled: true, params });
const keys = (values: number[]): ElementAnimations[string] => ({
	keys: values.map((value, i) => ({ id: `key-${i}`, time: mediaTime({ ticks: i * 1000 }), value, segmentToNext: "linear" as const, tangentMode: "flat" as const })),
});
const clip = (id: string, change: Partial<VideoElement> = {}): VideoElement => ({
	id,
	type: "video",
	name: id,
	mediaId: "interview",
	startTime: ZERO_MEDIA_TIME,
	duration: mediaTime({ ticks: 480_000 }),
	trimStart: ZERO_MEDIA_TIME,
	trimEnd: ZERO_MEDIA_TIME,
	params: {},
	...change,
});

describe("one clip's grade on another", () => {
	const from = clip("from", {
		effects: [effect("a", "grade-basic", { exposure: 0.4 }), effect("b", "color-wheels", { shAmt: 10 }), effect("c", "blur", { intensity: 5 })],
		animations: { "effects.a.params.exposure": keys([0, 1]), "effects.c.params.intensity": keys([1, 2]), "transform.positionX": keys([5, 6]) },
	});
	const to = clip("to", {
		effects: [effect("old", "curves"), effect("x", "blur", { intensity: 9 })],
		animations: { "effects.old.params.mix": keys([1, 2]), "effects.x.params.intensity": keys([3, 4]), opacity: keys([0, 1]) },
	});
	const { effects = [], animations = {} } = carryGrade({ from, to });

	test("replaces the grade and leaves the other effects alone", () => {
		expect(effects.map(({ type }) => type)).toEqual(["grade-basic", "color-wheels", "blur"]);
		expect(effects[0].params).toEqual({ exposure: 0.4 });
		expect(effects[2]).toEqual(effect("x", "blur", { intensity: 9 }));
	});

	test("gives every copy its own id and brings its keyframes along", () => {
		expect(effects.map(({ id }) => id)).not.toContain("a");
		expect(Object.keys(animations).sort()).toEqual([`effects.${effects[0].id}.params.exposure`, "effects.x.params.intensity", "opacity"].sort());
		const [copied, original] = [animations[`effects.${effects[0].id}.params.exposure`], from.animations?.["effects.a.params.exposure"]] as Array<{ keys: Array<{ id: string; value: number }> }>;
		expect(copied.keys.map(({ value }) => value)).toEqual([0, 1]);
		expect(copied.keys[0].id).not.toBe(original.keys[0].id);
	});

	test("without keyframes nothing is left behind", () => {
		expect(carryGrade({ from: clip("a", { effects: [effect("a", "curves")] }), to: clip("b") }).animations).toBeUndefined();
	});
});

describe("on the timeline", () => {
	function editorWith(clips: TimelineElement[]) {
		const track = { id: "main", type: "video", name: "Main", elements: clips };
		const steps: Array<Array<{ elementId: string; patch: Partial<TimelineElement> }>> = [];
		const editor = {
			scenes: { getActiveScene: () => ({ tracks: { overlay: [], main: track, audio: [] } }) },
			timeline: {
				getElementsWithTracks: ({ elements }: { elements: Array<{ elementId: string }> }) =>
					elements.flatMap(({ elementId }) => clips.filter(({ id }) => id === elementId).map((element) => ({ track, element }))),
				updateElements: ({ updates }: { updates: (typeof steps)[number] }) => steps.push(updates),
			},
		} as unknown as EditorCore;
		return { editor, steps };
	}
	const graded = clip("graded", { effects: [effect("a", "grade-basic", { exposure: 1 })] });
	const from = { trackId: "main", elementId: "graded" };

	test("every clip from the same file gets it in one step, others don't", () => {
		const { editor, steps } = editorWith([graded, clip("two"), clip("three"), clip("other", { mediaId: "music video" })]);
		expect(gradeSameSource({ editor, from })).toBe(2);
		expect(steps).toHaveLength(1);
		expect(steps[0].map(({ elementId }) => elementId)).toEqual(["two", "three"]);
	});

	test("says what is missing", () => {
		const { editor } = editorWith([graded, clip("plain", { mediaId: "x" })]);
		expect(() => gradeSameSource({ editor, from })).toThrow("No other clip on this timeline uses the same file.");
		expect(() => copyGradeTo({ editor, from: { trackId: "main", elementId: "plain" }, to: [from] })).toThrow("This clip has no grade to copy yet.");
		expect(() => copyGradeTo({ editor, from, to: [from] })).toThrow("Select the clips that should get this grade too.");
	});
});

describe("writing settings", () => {
	test("adds the tool in its place with all its defaults", () => {
		const { effects = [] } = withSettings({ element: clip("a", { effects: [effect("c", "curves"), effect("b", "blur")] }), type: "color-wheels", settings: { shAmt: 12 } });
		expect(effects.map(({ type }) => type)).toEqual(["curves", "color-wheels", "blur"]);
		expect(effects[1].params).toMatchObject({ shAmt: 12, mix: 100, hiLvl: 0 });
	});

	test("clears keyframes that would hide the new value, and only those", () => {
		const element = clip("a", {
			effects: [effect("g", "grade-basic", { exposure: 0, contrast: 0 })],
			animations: { "effects.g.params.exposure": keys([0, 1]), "effects.g.params.contrast": keys([0, 20]) },
		});
		const next = withSettings({ element, type: "grade-basic", settings: { exposure: 0.5 } });
		expect(Object.keys(next.animations ?? {})).toEqual(["effects.g.params.contrast"]);
		expect(settingsAt({ element: next, type: "grade-basic", localTime: 0 })).toMatchObject({ exposure: 0.5, contrast: 0, saturation: 100 });
	});
});
