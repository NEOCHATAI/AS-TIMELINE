import { describe, expect, test } from "bun:test";
import type { ParamDefinition } from "@/params";

const { MOST_BYTES, readTemplateFile, writeTemplateFile } = await import("../saved/format");
const { saveTemplate } = await import("../saved/save");
const { layoutSaved, refitGraphic } = await import("../saved/layout");
import type { Vocabulary } from "../saved/format";
import type { SourceTrack } from "../saved/save";
import type { TemplateMedia } from "../types";

const number = (key: string, min = -100_000, max = 100_000): ParamDefinition => ({ key, label: key, type: "number", default: 0, min, max, step: 1 });
const vocabulary: Vocabulary = {
	clip: [number("opacity", 0, 1), { key: "motion.loop", label: "Loop", type: "select", default: "none", options: [{ value: "none", label: "None" }, { value: "drift", label: "Drift" }] }],
	text: [
		{ key: "content", label: "Text", type: "text", default: "" },
		{ key: "color", label: "Color", type: "color", default: "#fff" },
		{ key: "fontFamily", label: "Font", type: "font", default: "Inter" },
		number("fontSize", 1, 400),
		number("transform.positionY"),
	],
	shape: (id) => (id === "rectangle" ? [number("transform.scaleX", 0, 100), number("transform.scaleY", 0, 100)] : null),
	effect: (type) => (type === "blur" ? [number("intensity", 0, 100)] : null),
	transition: (type) => (type === "fade" ? [] : null),
};

const canvas = { width: 1920, height: 1080 };
const T = 120_000;
const media = new Map<string, TemplateMedia>([
	["a", { id: "a", type: "video", name: "A", width: 1920, height: 1080, seconds: 30 }],
	["b", { id: "b", type: "image", name: "B", width: 1920, height: 1080 }],
]);
const clip = { type: "video", name: "Clip", params: {} };
const tracks: SourceTrack[] = [
	{
		elements: [
			{ ...clip, mediaId: "a", startTime: 2 * T, duration: 3 * T, params: { opacity: 0.8, secret: "x", volume: 3 }, effects: [{ type: "blur", params: { intensity: 20 }, enabled: true }, { type: "unknown", params: {}, enabled: true }] },
			{ ...clip, type: "image", mediaId: "b", startTime: 5 * T, duration: 2 * T, transitionIn: { type: "fade", duration: (T / 2) as never }, masks: [{ type: "rectangle", params: { centerX: -0.25, centerY: 0, width: 0.5, height: 1, rotation: 0, scale: 1 } }] },
		],
	},
	{ elements: [{ type: "text", name: "Title", startTime: 2 * T, duration: 2 * T, params: { content: "Hello", color: "#ffffff", fontFamily: "Bebas Neue", fontSize: 20, "transform.positionY": 200 } }] },
	{ elements: [{ type: "audio", name: "Song", startTime: 0, duration: 9 * T, params: {} }] },
];
const saved = () => saveTemplate({ name: "Mine", tracks, media, canvas, ticksPerSecond: T, vocabulary });

type Loose = Record<string, unknown>;
/** The saved file with something changed in it. */
const changed = (change: (file: { [key: string]: unknown; slots: Loose[]; graphics: Loose[] }) => void) => {
	const file = JSON.parse(writeTemplateFile(saved().file));
	change(file);
	return () => readTemplateFile({ text: JSON.stringify(file), vocabulary });
};

describe("saving a timeline", () => {
	test("clips become places, titles stay, times start at zero", () => {
		const { file, leftOut } = saved();
		expect(file.slots.map(({ clip: place, start, seconds }) => [place, start, seconds])).toEqual([[0, 0, 3], [1, 3, 2]]);
		expect(file.slots[0].look).toEqual({ opacity: 0.8 });
		expect(file.slots[0].effects).toEqual([{ type: "blur", params: { intensity: 20 } }]);
		expect(file.slots[1].transitionIn).toEqual({ type: "fade", seconds: 0.5 });
		expect(file.graphics[0].params.content).toBe("Hello");
		expect(leftOut).toEqual(["music and sounds"]);
	});

	test("a masked half becomes a half", () => {
		expect(saved().file.slots[1].cell).toEqual({ x: 0.25, y: 0.5, width: 0.5, height: 1 });
	});

	test("nothing of the person's files is in it", () => {
		const text = writeTemplateFile(saved().file);
		expect(text).not.toContain("mediaId");
		expect(text).not.toContain("secret");
	});

	test("a timeline without pictures is refused", () => {
		expect(() => saveTemplate({ name: "x", tracks: [tracks[1]], media, canvas, ticksPerSecond: T, vocabulary })).toThrow("no photos or videos");
	});
});

describe("reading a file", () => {
	test("what was saved can be read again", () => {
		const { file } = saved();
		expect(readTemplateFile({ text: writeTemplateFile(file), vocabulary })).toEqual(file);
	});

	test.each([
		["other files", () => readTemplateFile({ text: "hello", vocabulary }), "isn't a template"],
		["other JSON", () => readTemplateFile({ text: "[1]", vocabulary }), "isn't a template"],
		["huge files", () => readTemplateFile({ text: " ".repeat(MOST_BYTES + 1), vocabulary }), "too big"],
		["newer versions", changed((file) => { file.version = 2; }), "newer version"],
		["unknown effects", changed((file) => { file.slots[0].effects = [{ type: "evil", params: {} }]; }), "isn't installed"],
		["unknown transitions", changed((file) => { file.slots[1].transitionIn = { type: "evil", seconds: 1 }; }), "isn't installed"],
		["unknown shapes", changed((file) => { file.graphics[0] = { ...file.graphics[0], type: "graphic", definitionId: "lottie", params: {} }; }), "doesn't know"],
		["unknown clips", changed((file) => { file.graphics[0].type = "script"; }), "doesn't know"],
		["unknown settings", changed((file) => { file.slots[0].look = { onclick: "alert(1)" }; }), "unknown"],
		["extra fields", changed((file) => { file.slots[0].path = "C:/x"; }), "unknown"],
		["inherited fields", () => readTemplateFile({ text: writeTemplateFile(saved().file).replace('"look":{', '"look":{"__proto__":1,'), vocabulary }), "unknown"],
		["values out of range", changed((file) => { file.slots[0].look = { opacity: 7 }; }), "out of range"],
		["values of another kind", changed((file) => { file.slots[0].look = { opacity: "1" }; }), "out of range"],
		["colours with an address", changed((file) => { (file.graphics[0].params as Loose).color = "url(https://example.com)"; }), "out of range"],
		["fonts with an address", changed((file) => { (file.graphics[0].params as Loose).fontFamily = "https://example.com/a.woff"; }), "out of range"],
		["endless clips", changed((file) => { file.slots[0].seconds = 1e9; }), "out of range"],
		["too many clips", changed((file) => { file.slots = Array.from({ length: 201 }, () => file.slots[0]); }), "more than 200"],
		["no clips", changed((file) => { file.slots = []; }), "no places"],
	])("%s are refused", (_, read, message) => {
		expect(read).toThrow(message);
	});
});

describe("filling a saved template", () => {
	const photos = (count: number): TemplateMedia[] => Array.from({ length: count }, (_, index) => ({ id: `p${index}`, type: "image", name: "", width: 1000, height: 1000 }));

	test.each([1, 2, 3, 20])("%d clips", (count) => {
		const plan = layoutSaved({ file: saved().file, media: photos(count), canvas });
		expect(new Set(plan.clips.map(({ media: { id } }) => id)).size).toBe(count);
		let end = 0;
		for (const { start, seconds } of plan.clips) {
			expect(start).toBeCloseTo(end, 6);
			end = start + seconds;
		}
	});

	test("a video that is too short shortens its shot, not the others", () => {
		const plan = layoutSaved({ file: saved().file, media: [{ id: "s", type: "video", name: "", width: 1920, height: 1080, seconds: 1.5 }, ...photos(1)], canvas });
		expect(plan.clips.map(({ seconds }) => seconds)).toEqual([1.4, 2]);
		expect(plan.clips[1].start).toBe(1.4);
		// Two of the shot's three seconds, as before.
		expect(plan.graphics[0].seconds).toBeCloseTo((1.4 * 2) / 3, 6);
	});

	test("titles keep their size compared to a canvas of another shape", () => {
		const [graphic] = saved().file.graphics;
		const params = refitGraphic({ graphic, from: canvas, to: { width: 1080, height: 1920 } });
		// 0.5625 times as wide a canvas, measured in a height that is 1.78 times larger.
		expect(params.fontSize).toBeCloseTo(20 * 0.5625 * 0.5625, 3);
		expect(params["transform.positionY"]).toBeCloseTo(200 * (1920 / 1080), 2);
	});

	test("a shape across the whole canvas still covers it", () => {
		const params = refitGraphic({
			graphic: { type: "graphic", definitionId: "rectangle", name: "Shade", start: 0, seconds: 1, lane: 0, effects: [], params: { "transform.scaleX": 1920 / 1080, "transform.scaleY": 1 } },
			from: canvas,
			to: { width: 1080, height: 1920 },
		});
		expect(Number(params["transform.scaleX"]) * 1080).toBeCloseTo(1080, 0);
		expect(Number(params["transform.scaleY"]) * 1080).toBeCloseTo(1920, 0);
	});
});
