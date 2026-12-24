import { describe, expect, test } from "bun:test";
import { getScalarChannelValueAtTime } from "@/animation/interpolation";
import { setChannel, setPathExpression } from "@/animation/keyframes";
import type { ScalarAnimationChannel } from "@/animation/types";
import { createRig } from "@/compositing/rig";
import { at, picture, scene, title, video } from "@/editing/__tests__/open-project";
import type { Size } from "@/follow/place";
import type { MediaAsset } from "@/media/types";
import type { SceneTracks, TextElement, TimelineElement, VisualElement } from "@/timeline";
import { TICKS_PER_SECOND } from "@/wasm";
import { middleOf, onCanvas, type Rect, rectOf } from "../geometry";
import { type FilmedClip, type Picture, planReframe, type Sight, transformAt } from "../plan";
import { canvasFor, safeAreaOf } from "../shapes";
import type { MeasureTitle } from "../titles";
import { filmed, person, room } from "./film";

const WIDE = { width: 1920, height: 1080 };
const TALL = canvasFor({ shape: "9:16", from: WIDE });

/** Letters half as wide as they are high, in lines that wrap like the real ones. */
const measure: MeasureTitle = ({ element: { params }, canvasHeight }): Rect => {
	const size = Number(params.fontSize ?? 15) * (canvasHeight / 90);
	const box = Number(params["textBox.width"] ?? 0);
	const lines = String(params.content).split("\n").flatMap((line) => {
		const rows = [""];
		for (const word of line.split(" ")) {
			const longer = `${rows.at(-1)} ${word}`.trim();
			if (box > 0 && rows.at(-1) && longer.length * size * 0.5 > box) rows.push(word);
			else rows[rows.length - 1] = longer;
		}
		return rows;
	});
	const pad = params["background.enabled"] === true ? { x: (Number(params["background.paddingX"] ?? 30) * Number(params.fontSize ?? 15)) / 15, y: (Number(params["background.paddingY"] ?? 42) * Number(params.fontSize ?? 15)) / 15 } : { x: 0, y: 0 };
	const [width, height] = [Math.max(...lines.map(({ length }) => length)) * size * 0.5 + pad.x * 2, lines.length * size * 1.2 + pad.y * 2];
	return { left: params.textAlign === "left" ? -pad.x : -width / 2, top: -height / 2, width, height };
};

const plan = ({ tracks, sights = {}, pictures = {}, to = TALL }: { tracks: SceneTracks; sights?: Record<string, Sight>; pictures?: Record<string, Picture>; to?: Size }) =>
	planReframe({ tracks, from: WIDE, to, safe: safeAreaOf(to), pictureOf: ({ mediaId }: FilmedClip) => pictures[mediaId] ?? WIDE, sights: new Map(Object.entries(sights)), measure });

const allOf = (tracks: SceneTracks): TimelineElement[] => [...tracks.overlay, tracks.main].flatMap(({ elements }) => elements as TimelineElement[]);
const find = <T extends TimelineElement = FilmedClip>(tracks: SceneTracks, id: string) => allOf(tracks).find((element) => element.id === id) as T;

const rectAt = ({ clip, seconds, canvas = TALL, size = WIDE }: { clip: FilmedClip; seconds: number; canvas?: Size; size?: Size }) => rectOf({ picture: size, canvas, transform: transformAt({ element: clip, localTime: at(seconds) }) });

/** Bars would show if this ever failed. */
function expectFilled({ clip, canvas = TALL, size }: { clip: FilmedClip; canvas?: Size; size?: Size }) {
	for (let seconds = 0; seconds <= clip.duration / TICKS_PER_SECOND; seconds += 1 / 30) {
		const { left, top, width, height } = rectAt({ clip, seconds, canvas, size });
		expect(left).toBeLessThanOrEqual(-canvas.width / 2 + 0.5);
		expect(top).toBeLessThanOrEqual(-canvas.height / 2 + 0.5);
		expect(left + width).toBeGreaterThanOrEqual(canvas.width / 2 - 0.5);
		expect(top + height).toBeGreaterThanOrEqual(canvas.height / 2 - 0.5);
	}
}

/** Where a spot of the footage is in the new picture: 0 in the middle, 1 at its edge. */
const across = ({ clip, seconds, x, canvas = TALL }: { clip: FilmedClip; seconds: number; x: number; canvas?: Size }) =>
	onCanvas({ at: { x, y: 0.4 }, picture: WIDE, canvas, transform: transformAt({ element: clip, localTime: at(seconds) }), fileSeconds: 0 }).x / (canvas.width / 2);

const keysOf = (clip: FilmedClip, path = "transform.positionX") => (clip.animations?.[path] as ScalarAnimationChannel | undefined)?.keys ?? [];

const sitting = (x: number, seconds: number) => filmed({ seconds, paint: () => person({ x, behind: room() }) });
const walk = (time: number) => (time < 3 ? 0.2 : time > 6 ? 0.8 : 0.2 + ((time - 3) / 3) * 0.6);
const walking = filmed({ seconds: 10, paint: (time) => person({ x: walk(time), behind: room() }) });

describe("clips that are the picture", () => {
	test("sizes", () => {
		expect(TALL).toEqual({ width: 1080, height: 1920 });
		expect(canvasFor({ shape: "4:5", from: WIDE })).toEqual({ width: 1080, height: 1350 });
		expect(canvasFor({ shape: "1:1", from: { width: 3840, height: 2160 } })).toEqual({ width: 2160, height: 2160 });
	});

	for (const shape of ["9:16", "4:5", "1:1"] as const) {
		test(`${shape}: fills the canvas, with a still subject in it and no keyframes`, () => {
			const to = canvasFor({ shape, from: WIDE });
			for (const x of [0.15, 0.5, 0.85]) {
				const { tracks, report } = plan({ to, tracks: scene({ main: [video("a", 0, 4)] }), sights: { a: sitting(x, 4) } });
				const clip = find(tracks, "a");
				expectFilled({ clip, canvas: to });
				expect(Math.abs(across({ clip, seconds: 2, x, canvas: to }))).toBeLessThan(0.75);
				expect(keysOf(clip)).toHaveLength(0);
				expect(report).toEqual({ pictures: 1, moving: 0, titles: 0 });
			}
		});
	}

	test("goes along with somebody who walks, and stands still before and after", () => {
		const { tracks, report } = plan({ tracks: scene({ main: [video("a", 5, 10)] }), sights: { a: walking } });
		const clip = find(tracks, "a");
		expectFilled({ clip });
		expect(report.moving).toBe(1);
		for (let seconds = 0; seconds <= 10; seconds += 0.1) expect(Math.abs(across({ clip, seconds, x: walk(seconds) }))).toBeLessThan(0.95);
		const xAt = (seconds: number) => transformAt({ element: clip, localTime: at(seconds) }).position.x;
		expect(xAt(2)).toBeCloseTo(xAt(0), 1);
		expect(xAt(10)).toBeCloseTo(xAt(7.5), 1);
		expect(keysOf(clip).length).toBeLessThan(9);
	});

	test("without anything known it shows the middle", () => {
		const clip = find(plan({ tracks: scene({ main: [video("a", 0, 4)] }) }).tracks, "a");
		expectFilled({ clip });
		expect(across({ clip, seconds: 1, x: 0.5 })).toBeCloseTo(0, 5);
	});

	test("film with bars and upright film are filled too", () => {
		for (const size of [{ width: 1920, height: 804 }, { width: 1080, height: 1920 }, { width: 1440, height: 1080 }]) {
			const clip = find(plan({ tracks: scene({ main: [video("a", 0, 2)] }), pictures: { film: size } }).tracks, "a");
			expectFilled({ clip, size });
			const { width, height } = rectAt({ clip, seconds: 1, size });
			// No larger than needed.
			expect(Math.min(width / TALL.width, height / TALL.height)).toBeCloseTo(1, 2);
		}
	});

	test("a photo with an own zoom keeps it, and stays on its subject", () => {
		const keys = (from: number, to: number): ScalarAnimationChannel => ({ keys: [0, 4].map((time, index) => ({ id: `${time}`, time: at(time), value: index ? to : from, segmentToNext: "linear", tangentMode: "flat" })) });
		let animations = setChannel({ animations: undefined, propertyPath: "transform.scaleX", channel: keys(1, 1.3) });
		animations = setChannel({ animations, propertyPath: "transform.scaleY", channel: keys(1, 1.3) });
		animations = setChannel({ animations, propertyPath: "transform.positionX", channel: keys(0, -80) });
		const clip = find(plan({ tracks: scene({ main: [picture("a", 0, 4, { animations })] }), sights: { a: sitting(0.8, 0) } }).tracks, "a");
		expectFilled({ clip });
		expect(rectAt({ clip, seconds: 4 }).width / rectAt({ clip, seconds: 0 }).width).toBeCloseTo(1.3, 3);
		expect(Math.abs(across({ clip, seconds: 0, x: 0.8 }))).toBeLessThan(0.8);
	});

	test("own keyframes and a moving picture work together", () => {
		const keys: ScalarAnimationChannel = { keys: [0, 10].map((time, index) => ({ id: `${time}`, time: at(time), value: index ? 60 : -60, segmentToNext: "linear", tangentMode: "flat" })) };
		const own = video("a", 0, 10, { params: { "transform.scaleX": 1.2, "transform.scaleY": 1.2 }, animations: setChannel({ animations: undefined, propertyPath: "transform.positionX", channel: keys }) });
		const clip = find(plan({ tracks: scene({ main: [own] }), sights: { a: walking } }).tracks, "a");
		expectFilled({ clip });
		for (let seconds = 0; seconds <= 10; seconds += 0.25) expect(Math.abs(across({ clip, seconds, x: walk(seconds) }))).toBeLessThan(1);
	});

	test("a formula goes on working", () => {
		const animations = setPathExpression({ animations: undefined, propertyPath: "transform.positionX", expression: "value + sin(time * 90) * 10" });
		const own = video("a", 0, 10, { params: { "transform.scaleX": 1.1, "transform.scaleY": 1.1, "transform.positionX": 5 }, animations });
		const clip = find(plan({ tracks: scene({ main: [own] }), sights: { a: walking } }).tracks, "a");
		const [before, after] = [own, clip].map((element) => [0, 0.3, 1, 1.7].map((seconds) => transformAt({ element, localTime: at(seconds) }).position.x));
		const zoom = 1920 / 1080;
		for (const index of [1, 2, 3]) expect(after[index] - after[0]).toBeCloseTo((before[index] - before[0]) * zoom, 0);
	});
});

describe("cuts", () => {
	const at80 = sitting(0.8, 4);
	const at20 = sitting(0.2, 4);

	test("two shots: each on its own subject from the first frame, no slide", () => {
		const { tracks } = plan({ tracks: scene({ main: [video("a", 0, 4), video("b", 4, 4, { mediaId: "other" })] }), sights: { a: at20, b: at80 } });
		const [a, b] = [find(tracks, "a"), find(tracks, "b")];
		expect(keysOf(a)).toHaveLength(0);
		expect(keysOf(b)).toHaveLength(0);
		expect(Math.abs(across({ clip: a, seconds: 3.99, x: 0.2 }))).toBeLessThan(0.7);
		expect(Math.abs(across({ clip: b, seconds: 0, x: 0.8 }))).toBeLessThan(0.7);
	});

	test("a cut inside a clip: a jump on that very frame", () => {
		const sight = filmed({ seconds: 8, paint: (time) => person({ x: time < 4.1 ? 0.2 : 0.8, behind: room(time < 4.1 ? 0 : 40) }), cuts: [4.1] });
		const clip = find(plan({ tracks: scene({ main: [video("a", 2, 8)] }), sights: { a: sight } }).tracks, "a");
		expectFilled({ clip });
		expect(across({ clip, seconds: 4.066, x: 0.2 })).toBeCloseTo(across({ clip, seconds: 0, x: 0.2 }), 3);
		expect(across({ clip, seconds: 4.1, x: 0.8 })).toBeCloseTo(across({ clip, seconds: 8, x: 0.8 }), 3);
		expect(Math.abs(across({ clip, seconds: 4.1, x: 0.8 }))).toBeLessThan(0.7);
	});

	test("a clip cut in two without a change is framed as one", () => {
		const whole = find(plan({ tracks: scene({ main: [video("a", 0, 10)] }), sights: { a: walking } }).tracks, "a");
		const part = (from: number, to: number): Sight => ({
			looks: walking.looks.filter(({ time }) => time >= at(from) && time <= at(to)).map((look) => ({ ...look, time: look.time - at(from) })),
			cuts: [],
		});
		const { tracks } = plan({ tracks: scene({ main: [video("a", 0, 4.4), video("b", 4.4, 5.6, { from: 4.4 })] }), sights: { a: part(0, 4.4), b: part(4.4, 10) } });
		const xAt = (id: string, seconds: number) => transformAt({ element: find(tracks, id), localTime: at(seconds) }).position.x;
		// In the middle of the walk, so in the middle of the move.
		expect(xAt("a", 4.4)).toBeCloseTo(xAt("b", 0), 0);
		for (const seconds of [1, 3.8, 4.3, 4.5, 5.2, 8]) {
			const cut = seconds < 4.4 ? xAt("a", seconds) : xAt("b", seconds - 4.4);
			expect(Math.abs(cut - transformAt({ element: whole, localTime: at(seconds) }).position.x)).toBeLessThan(90);
		}
	});

	test("a jump cut in an interview doesn't shift the frame", () => {
		const { tracks } = plan({ tracks: scene({ main: [video("a", 0, 4), video("b", 4, 4, { from: 20 })] }), sights: { a: sitting(0.6, 4), b: sitting(0.63, 4) } });
		expect(find(tracks, "b").params["transform.positionX"]).toBe(find(tracks, "a").params["transform.positionX"]);
	});
});

describe("what lies over the picture", () => {
	test("a small picture in a corner stays in that corner, as large as it was", () => {
		const params = { "transform.scaleX": 0.25, "transform.scaleY": 0.25, "transform.positionX": 680, "transform.positionY": -365 };
		const { tracks, report } = plan({ tracks: scene({ main: [video("a", 0, 4)], video: [video("cam", 0, 4, { params })] }) });
		const { left, top, width, height } = rectAt({ clip: find(tracks, "cam"), seconds: 1 });
		expect(report.pictures).toBe(1);
		expect(width).toBeCloseTo(480, 0);
		expect(left + width).toBeLessThanOrEqual(TALL.width / 2);
		expect(left + width).toBeGreaterThan(TALL.width / 2 - 60);
		expect(top).toBeGreaterThanOrEqual(-TALL.height / 2);
		expect(top + height).toBeLessThan(-500);
	});

	test("a see-through picture shrinks to fit instead of being cropped", () => {
		const logo: Picture = { ...WIDE, content: { left: 0.05, top: 0.8, width: 0.8, height: 0.15 } };
		const { tracks } = plan({ tracks: scene({ main: [video("a", 0, 4)], video: [picture("logo", 0, 4)] }), pictures: { photo: logo } });
		const clip = find(tracks, "logo");
		const corner = (x: number, y: number) => onCanvas({ at: { x, y }, picture: WIDE, canvas: TALL, transform: transformAt({ element: clip, localTime: 0 }), fileSeconds: 0 });
		expect(corner(0.05, 0.8).x).toBeGreaterThan(-540);
		expect(corner(0.85, 0.95).x).toBeLessThan(540);
		expect(corner(0.85, 0.95).y).toBeLessThan(960);
		expect(corner(0.05, 0.8).y).toBeGreaterThan(400);
	});

	test("something tied to a clip stays on the same spot of it, also while that moves", () => {
		const main = video("a", 0, 10, { family: "a" } as object);
		const rest = { position: { x: 0, y: 0 }, scaleX: 1, scaleY: 1, rotate: 0 };
		const tag = title("tag", 0, 10, { params: { content: "tag", fontSize: 5, "transform.positionX": -500, "transform.positionY": -200 }, parent: { to: { id: "a", family: "a" }, rest } } as object);
		const before = scene({ main: [main], text: [tag] });
		const { tracks } = plan({ tracks: before, sights: { a: walking } });
		const poses = (of: SceneTracks, canvas: Size, seconds: number) => {
			const rig = createRig({ tracks: [...of.overlay, of.main].filter((track) => track.type !== "audio"), canvas, mediaAssets: [{ id: "film", ...WIDE } as MediaAsset] });
			const poseOf = (id: string) => rig.poseOf({ element: find<VisualElement>(of, id), time: at(seconds) });
			return { picture: poseOf("a"), tag: poseOf("tag") };
		};
		for (const seconds of [0, 2, 4.5, 6, 9]) {
			const [was, is] = [poses(before, WIDE, seconds), poses(tracks, TALL, seconds)];
			const zoom = TALL.height / WIDE.height;
			expect(is.tag.position.x - is.picture.position.x).toBeCloseTo((was.tag.position.x - was.picture.position.x) * zoom, 0);
			expect(is.tag.position.y - is.picture.position.y).toBeCloseTo((was.tag.position.y - was.picture.position.y) * zoom, 0);
		}
	});

	test("two clips tied to each other don't go round for ever", () => {
		const rest = { position: { x: 0, y: 0 }, scaleX: 1, scaleY: 1, rotate: 0 };
		const tied = (id: string, to: string) => title(id, 0, 2, { family: id, parent: { to: { id: to, family: to }, rest } } as object);
		const tracks = scene({ main: [video("m", 0, 2)], text: [tied("a", "b"), { ...tied("b", "a"), startTime: at(2) }] });
		expect(allOf(plan({ tracks }).tracks)).toHaveLength(3);
	});
});

describe("titles", () => {
	const titled = (params: TextElement["params"], to = TALL) => {
		const { tracks } = plan({ to, tracks: scene({ main: [video("a", 0, 4)], text: [title("t", 0, 4, { params })] }) });
		const element = find<TextElement>(tracks, "t");
		const rect = measure({ element, canvasHeight: to.height });
		const { position, scaleX, scaleY } = transformAt({ element, localTime: 0 });
		return { element, rect: { left: position.x + rect.left * scaleX, top: position.y + rect.top * scaleY, width: rect.width * scaleX, height: rect.height * scaleY } };
	};
	const expectSafe = ({ left, top, width, height }: Rect, to: Size) => {
		const safe = safeAreaOf(to);
		expect(left).toBeGreaterThanOrEqual(to.width * (safe.side - 0.5) - 1);
		expect(left + width).toBeLessThanOrEqual(to.width * (0.5 - safe.side) + 1);
		expect(top).toBeGreaterThanOrEqual(to.height * (safe.top - 0.5) - 1);
		expect(top + height).toBeLessThanOrEqual(to.height * (0.5 - safe.bottom) + 1);
	};

	for (const shape of ["9:16", "4:5", "1:1"] as const) {
		test(`${shape}: long, short, low, high, left and boxed ones all end up in the safe area`, () => {
			const to = canvasFor({ shape, from: WIDE });
			const places = [{}, { "transform.positionY": 430 }, { "transform.positionY": -470 }, { "transform.positionX": -850, "transform.positionY": 350, textAlign: "left" }];
			const contents = ["Hi", "The quick brown fox jumps over the lazy dog", "Unbelievable", "Line one\nand line two of it"];
			for (const place of places) for (const content of contents) for (const box of [{}, { "background.enabled": true }]) expectSafe(titled({ content, fontSize: 9, ...place, ...box }, to).rect, to);
		});
	}

	test("a short one is as large as it was, in the same place", () => {
		const { element, rect } = titled({ content: "Hello", fontSize: 9 });
		const before = measure({ element: title("t", 0, 4, { params: { content: "Hello", fontSize: 9 } }), canvasHeight: WIDE.height });
		expect(rect.width).toBeCloseTo(before.width, 0);
		expect(middleOf(rect).x).toBeCloseTo(0, 5);
		expect(middleOf(rect).y).toBeCloseTo(0, 5);
		expect(element.params["textBox.width"]).toBeUndefined();
	});

	test("a long one gets more lines, not small letters", () => {
		const { element } = titled({ content: "Seven little words on one long line", fontSize: 9 });
		const letters = (Number(element.params.fontSize) * TALL.height) / 90;
		expect(letters).toBeGreaterThan(((9 * WIDE.height) / 90) * 0.85);
		expect(Number(element.params["textBox.width"])).toBeGreaterThan(0);
	});

	test("captions keep one size", () => {
		const captions = ["Yes", "Internationalization", "and so on"].map((content, index) => title(`c${index}`, index, 1, { params: { content, fontSize: 12, "transform.positionY": 420 } }));
		const { tracks, report } = plan({ tracks: scene({ main: [video("a", 0, 4)], text: captions }) });
		const sizes = captions.map(({ id }) => find<TextElement>(tracks, id).params.fontSize);
		expect(new Set(sizes).size).toBe(1);
		expect(report.titles).toBe(3);
	});

	test("one that flies in still does", () => {
		const keys: ScalarAnimationChannel = { keys: [[0, -1600], [0.5, 0]].map(([time, value]) => ({ id: `${time}`, time: at(time), value, segmentToNext: "linear", tangentMode: "flat" })) };
		const flying = title("t", 0, 4, { params: { content: "Hello", fontSize: 9 }, animations: setChannel({ animations: undefined, propertyPath: "transform.positionX", channel: keys }) });
		const moved = find<TextElement>(plan({ tracks: scene({ main: [video("a", 0, 4)], text: [flying] }) }).tracks, "t").animations?.["transform.positionX"] as ScalarAnimationChannel;
		expect(getScalarChannelValueAtTime({ channel: moved, time: 0, fallbackValue: 0 })).toBeLessThan(-TALL.width);
		expect(getScalarChannelValueAtTime({ channel: moved, time: at(1), fallbackValue: 0 })).toBeCloseTo(0, 3);
	});
});

test("the timeline it was given stays as it was", () => {
	const tracks = scene({ main: [video("a", 0, 10)], text: [title("t", 0, 4)] });
	const before = structuredClone(tracks);
	plan({ tracks, sights: { a: walking } });
	expect(tracks).toEqual(before);
	const empty = scene({});
	expect(plan({ tracks: empty }).tracks).toEqual(empty);
});
