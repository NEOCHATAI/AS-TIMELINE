import { beforeEach, describe, expect, test } from "bun:test";
import type { ElementAnimations } from "@/animation/types";
import type { EditorCore } from "@/core";
import type { ElementRef, SceneTracks, TimelineElement } from "@/timeline";
import { copySettings, getCopiedSettings, pasteSettings } from "../actions";
import { allTracks } from "../clips";
import type { SettingsGroup } from "../paste-settings";
import { at, drift, layout, openProject, picture, scene, sound, title, video } from "./open-project";

let editor: EditorCore;
const open = (tracks: SceneTracks) => {
	editor = openProject({ tracks });
};
const find = (id: string) => {
	for (const track of allTracks(editor.scenes.getActiveScene().tracks)) {
		const element = track.elements.find((clip) => clip.id === id);
		if (element) return { ref: { trackId: track.id, elementId: id }, element: element as TimelineElement };
	}
	throw new Error(id);
};
const refs = (...ids: string[]): ElementRef[] => ids.map((id) => find(id).ref);
const copy = (...ids: string[]) => {
	editor.selection.setSelectedElements({ elements: refs(...ids) });
	editor.clipboard.copy();
};
const paste = (id: string, groups?: SettingsGroup[]) => pasteSettings({ editor, targets: refs(id), groups });
const video_ = (id: string) => find(id).element as Extract<TimelineElement, { type: "video" }>;

const fade: ElementAnimations = {
	opacity: {
		keys: [
			{ id: "k1", time: at(0), value: 0, segmentToNext: "linear", tangentMode: "flat" },
			{ id: "k2", time: at(3), value: 1, segmentToNext: "linear", tangentMode: "flat" },
		],
	},
	"effects.blur1.params.amount": {
		keys: [
			{ id: "k3", time: at(0), value: 5, segmentToNext: "linear", tangentMode: "flat" },
			{ id: "k4", time: at(1), value: 50, segmentToNext: "linear", tangentMode: "flat" },
		],
	},
};

const styled = () =>
	video("a", 0, 4, {
		params: { "transform.scaleX": 1.5, "transform.positionX": 100, volume: -6, "audio.fadeIn": 1, "motion.in": "pop", muted: true },
		effects: [
			{ id: "blur1", type: "gaussian-blur", params: { amount: 5 }, enabled: true },
			{ id: "wheels", type: "color-wheels", params: { gain: 1 }, enabled: false },
		],
		masks: [
			{
				id: "m",
				type: "ellipse",
				params: { feather: 0, inverted: false, strokeColor: "#fff", strokeWidth: 0, strokeAlign: "center", centerX: 0, centerY: 0, width: 1, height: 1, rotation: 0, scale: 1 },
			},
		],
		animations: fade,
		retime: { rate: 2 },
	});

describe("paste settings", () => {
	beforeEach(() => {
		open(
			scene({
				main: [styled(), video("b", 4, 2, { from: 5, params: { content: "x", "transform.rotate": 45, volume: 3 } }), video("c", 6, 4)],
				text: [title("t", 0, 2, { params: { content: "Hello", fontSize: 40, color: "#ff0000", "transform.positionY": 200 } }), title("u", 2, 2)],
				audio: [sound("s", 0, 4)],
			}),
		);
	});

	test("gives a clip the whole look but leaves its footage, place and length", () => {
		copy("a");
		expect(paste("b")).toBe(1);
		const b = video_("b");
		expect(b).toMatchObject({ startTime: at(4), duration: at(2), trimStart: at(5) });
		expect(b.retime).toBeUndefined();
		expect(b.params).toMatchObject({ "transform.scaleX": 1.5, "transform.positionX": 100, volume: -6, "audio.fadeIn": 1, "motion.in": "pop" });
		// The rotation it had is not part of the copied look.
		expect(b.params["transform.rotate"]).toBe(0);
		expect(b.params.muted).toBeUndefined();
		expect(b.effects?.map(({ type, enabled }) => [type, enabled])).toEqual([["color-wheels", false], ["gaussian-blur", true]]);
		expect(b.masks).toHaveLength(1);
		editor.command.undo();
		expect(video_("b").params["transform.rotate"]).toBe(45);
		expect(editor.command.canUndo()).toBe(false);
	});

	test("the copies are separate: new ids, and keyframes that follow their effect", () => {
		copy("a");
		paste("b");
		const [a, b] = [video_("a"), video_("b")];
		const blur = b.effects?.find(({ type }) => type === "gaussian-blur");
		expect(blur?.id).not.toBe("blur1");
		expect(b.masks?.[0].id).not.toBe("m");
		expect(Object.keys(b.animations ?? {}).sort()).toEqual([`effects.${blur?.id}.params.amount`, "opacity"].sort());
		expect(JSON.stringify(b.animations)).not.toContain('"k1"');
		expect(JSON.stringify(a.animations)).toContain('"k1"');
		// The fade was three seconds, the clip is two.
		const channel = b.animations?.opacity as { keys: { time: number; value: number }[] };
		expect(Math.max(...channel.keys.map(({ time }) => time))).toBeLessThanOrEqual(at(2));
		expect(channel.keys.at(-1)?.value).toBeCloseTo(2 / 3, 2);
	});

	test("only the chosen groups change", () => {
		copy("a");
		paste("b", ["color"]);
		expect(video_("b").effects?.map(({ type }) => type)).toEqual(["color-wheels"]);
		expect(video_("b").params).toMatchObject({ "transform.rotate": 45, volume: 3 });
		expect(video_("b").animations).toBeUndefined();
		paste("b", ["effects"]);
		expect(video_("b").effects?.map(({ type }) => type)).toEqual(["color-wheels", "gaussian-blur"]);
		paste("b", ["effects"]);
		expect(video_("b").effects).toHaveLength(2);
	});

	test("speed comes only when asked for, and later clips make room", () => {
		copy("a");
		paste("b", ["speed"]);
		expect(video_("b").retime?.rate).toBe(2);
		expect(video_("b").duration).toBe(at(1));
		expect(drift(video_("b"))).toBe(0);
		open(scene({ main: [video("slow", 0, 4, { retime: { rate: 0.5 } }), video("b", 4, 2), video("c", 6, 4)] }));
		copy("slow");
		paste("b", ["speed"]);
		expect(layout(editor.scenes.getActiveScene().tracks)).toEqual({ slow: [0, 4], b: [4, 8], c: [8, 12] });
		editor.command.undo();
		expect(layout(editor.scenes.getActiveScene().tracks)).toEqual({ slow: [0, 4], b: [4, 6], c: [6, 10] });
	});

	test("a ramp is fitted to the clip, and backwards turns the footage around", () => {
		const curve = [{ at: 0, rate: 1 }, { at: at(4), rate: 3 }];
		open(scene({ main: [video("r", 0, 2, { retime: { rate: 2, curve, reverse: true } }), video("b", 2, 8, { from: 10, file: 30 })] }));
		copy("r");
		const before = video_("b");
		paste("b", ["speed"]);
		const b = video_("b");
		expect(b.retime?.reverse).toBe(true);
		expect(b.retime?.curve?.map(({ rate }) => rate)).toEqual([1, 3]);
		expect(b.retime?.curve?.[1].at).toBe(at(8));
		expect([b.trimStart, b.trimEnd]).toEqual([before.trimEnd, before.trimStart]);
		expect(drift(b)).toBeLessThanOrEqual(2);
	});

	test("a title gives its style, never its words", () => {
		copy("t");
		pasteSettings({ editor, targets: refs("u") });
		expect(find("u").element.params).toMatchObject({ content: "u", fontSize: 40, color: "#ff0000", "transform.positionY": 200 });
	});

	test("clips of another kind get what both have", () => {
		copy("a");
		paste("u");
		expect(find("u").element.params).toMatchObject({ content: "u", "transform.scaleX": 1.5 });
		expect(find("u").element.params.volume).toBeUndefined();
		expect("masks" in find("u").element).toBe(false);
		paste("s");
		expect(find("s").element.params).toMatchObject({ volume: -6, "audio.fadeIn": 1 });
		expect("effects" in find("s").element).toBe(false);
	});

	test("lists what can be pasted and what was changed", () => {
		expect(getCopiedSettings({ editor, targets: refs("b") })).toEqual([]);
		copy("a");
		const changed = getCopiedSettings({ editor, targets: refs("b") });
		expect(changed.map(({ id }) => id)).toEqual(["transform", "color", "effects", "masks", "motion", "sound", "speed"]);
		expect(changed.every(({ isChanged }) => isChanged)).toBe(true);
		copy("c");
		expect(getCopiedSettings({ editor, targets: refs("b") }).some(({ isChanged }) => isChanged)).toBe(false);
		expect(getCopiedSettings({ editor, targets: refs("s") }).map(({ id }) => id)).toEqual(["sound", "speed"]);
	});

	test("choosing an unchanged group sets it back", () => {
		copy("c");
		paste("b", ["transform"]);
		expect(video_("b").params["transform.rotate"]).toBe(0);
	});

	test("works without the clipboard, and says what is missing", () => {
		expect(() => paste("b")).toThrow("Copy a clip first");
		copy("c");
		expect(() => paste("b")).toThrow("no changed settings");
		expect(copySettings({ editor, from: refs("a")[0], targets: refs("b", "c") })).toBe(2);
		expect(() => pasteSettings({ editor, targets: [] })).toThrow("Select the clips");
		expect(() => paste("s", ["masks"])).toThrow("can't have");
	});

	test("photos take the look of a video", () => {
		open(scene({ main: [styled(), picture("p", 4, 3)] }));
		copy("a");
		paste("p");
		const { element } = find("p");
		expect(element.duration).toBe(at(3));
		expect("effects" in element && element.effects).toHaveLength(2);
		expect("retime" in element).toBe(false);
	});
});