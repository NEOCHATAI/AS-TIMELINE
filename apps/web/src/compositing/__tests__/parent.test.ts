import { describe, expect, test } from "bun:test";
import type { ElementAnimations, ScalarAnimationKey } from "@/animation/types";
import type { MediaAsset } from "@/media/types";
import type { Transform } from "@/rendering";
import type { ImageElement, SceneTracks, TimelineElement, TScene, VideoElement, VisualElement } from "@/timeline";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";
import { placedClips, type ClipUpdate } from "../clips";
import { isController } from "../controller";
import { hasNewOrphans, settleOrphans } from "../orphans";
import { planController } from "../plan-controller";
import { leadersOf, movedBy, planParent, rigOf, shownPose } from "../plan-parent";
import type { CompositingFields } from "../types";

const s = (seconds: number) => mediaTime({ ticks: Math.round(seconds * TICKS_PER_SECOND) });
const canvas = { width: 1920, height: 1080 };
const file: MediaAsset = { id: "file", name: "file", type: "video", file: new File([], "a.mp4"), url: "blob:a", width: 1280, height: 720, duration: 10 };
const params = ({ x = 0, y = 0, scale = 1, scaleY = scale, rotate = 0, ...more }: { x?: number; y?: number; scale?: number; scaleY?: number; rotate?: number; [key: string]: number | string | undefined } = {}) => ({
	"transform.positionX": x,
	"transform.positionY": y,
	"transform.scaleX": scale,
	"transform.scaleY": scaleY,
	"transform.rotate": rotate,
	...(more as Record<string, number | string>),
});
const clip = (id: string, more: Partial<VideoElement> & CompositingFields = {}): VideoElement => ({
	id,
	name: id,
	type: "video",
	mediaId: "file",
	startTime: s(0),
	duration: s(10),
	trimStart: s(0),
	trimEnd: s(0),
	params: params(),
	...more,
});
const keys = (...points: Array<[number, number]>): { keys: ScalarAnimationKey[] } => ({
	keys: points.map(([time, value], index) => ({ id: `k${index}`, time: s(time), value, segmentToNext: "linear", tangentMode: "flat" })),
});
/** One track per clip, the first one on top. */
const timeline = (...clips: Array<VideoElement | ImageElement>): SceneTracks => ({
	overlay: clips.slice(0, -1).map((element) => ({ id: `track-${element.id}`, name: "", type: "video", muted: false, hidden: false, elements: [element] })),
	main: { id: "main", name: "", type: "video", muted: false, hidden: false, elements: clips.slice(-1) },
	audio: [],
});
const stage = (tracks: SceneTracks) => ({ tracks, canvas, mediaAssets: [file], fps: 30 });
const change = (tracks: SceneTracks, updates: readonly ClipUpdate[]): SceneTracks => {
	const apply = <T extends SceneTracks["main"] | SceneTracks["overlay"][number]>(track: T): T =>
		({ ...track, elements: track.elements.map((element) => updates.filter(({ elementId }) => elementId === element.id).reduce((next, { patch }) => ({ ...next, ...patch }) as TimelineElement, element as TimelineElement)) }) as T;
	return { overlay: tracks.overlay.map(apply), main: apply(tracks.main), audio: tracks.audio };
};
const pose = (tracks: SceneTracks, id: string, seconds: number): Transform => {
	const element = placedClips(tracks).find((placed) => placed.element.id === id)?.element as VisualElement;
	return rigOf(stage(tracks)).poseOf({ element, time: s(seconds) });
};
const expectPose = (actual: Transform, wanted: Transform, digits = 6) => {
	expect(actual.position.x).toBeCloseTo(wanted.position.x, digits);
	expect(actual.position.y).toBeCloseTo(wanted.position.y, digits);
	expect(actual.scaleX).toBeCloseTo(wanted.scaleX, digits);
	expect(actual.scaleY).toBeCloseTo(wanted.scaleY, digits);
	expect(Math.cos(((actual.rotate - wanted.rotate) * Math.PI) / 180)).toBeCloseTo(1, digits);
};
const tie = (tracks: SceneTracks, child: string, parent: string | null, seconds = 0) =>
	change(tracks, planParent({ ...stage(tracks), clipIds: [child], parentId: parent, time: s(seconds) }));
const byId = (tracks: SceneTracks, id: string) => placedClips(tracks).find(({ element }) => element.id === id)?.element as VideoElement & CompositingFields;

const moving: ElementAnimations = {
	"transform.positionX": keys([0, 0], [10, 1000]),
	"transform.rotate": keys([0, 0], [10, 90]),
	"transform.scaleX": keys([0, 1], [10, 3]),
	"transform.scaleY": keys([0, 1], [10, 3]),
};

describe("tying a clip to another one", () => {
	const tracks = timeline(clip("child", { params: params({ x: 300, y: -200, scale: 0.4, rotate: 20 }) }), clip("parent", { params: params({ x: 50, y: 80, scale: 1.5, rotate: 45 }), animations: moving }));

	test("nothing jumps, whenever it is done", () => {
		const before = pose(tracks, "child", 4);
		expectPose(pose(tie(tracks, "child", "parent", 4), "child", 4), before);
	});

	test("it moves, grows and turns around the parent", () => {
		const still = timeline(clip("child", { params: params({ x: 100 }) }), clip("parent"));
		const tied = tie(still, "child", "parent");
		const moved = change(tied, [{ trackId: "main", elementId: "parent", patch: { params: params({ x: 10, y: 20, scale: 2, rotate: 90 }) } }]);
		expectPose(pose(moved, "child", 0), { position: { x: 10, y: 220 }, scaleX: 2, scaleY: 2, rotate: 90 });
	});

	test("the child's own keyframes and formulas go on inside the parent's space", () => {
		const own = timeline(clip("child", { animations: { "transform.positionX": { ...keys([0, 0], [10, 100]), expression: "value + 5" } } }), clip("parent"));
		const moved = change(tie(own, "child", "parent"), [{ trackId: "main", elementId: "parent", patch: { params: params({ rotate: 90 }) } }]);
		expectPose(pose(moved, "child", 5), { position: { x: 0, y: 55 }, scaleX: 1, scaleY: 1, rotate: 90 });
	});

	test("a parent's motion preset takes the child along", () => {
		const animated = timeline(clip("child"), clip("parent", { params: { ...params(), "motion.in": "slide-left" } }));
		const tied = tie(animated, "child", "parent", 5);
		const [child, parent] = [pose(tied, "child", 0.05), pose(tied, "parent", 0.05)];
		expect(Math.abs(parent.position.x)).toBeGreaterThan(100);
		expectPose(child, parent);
	});

	test("chains work, and each link counts once", () => {
		const three = timeline(clip("a", { params: params({ x: 100 }) }), clip("b", { params: params({ x: 50 }) }), clip("c"));
		const chained = tie(tie(three, "a", "b"), "b", "c");
		const moved = change(chained, [
			{ trackId: "main", elementId: "c", patch: { params: params({ y: 7 }) } },
			{ trackId: "track-b", elementId: "b", patch: { params: params({ x: 60 }) } },
		]);
		expectPose(pose(moved, "a", 0), { position: { x: 110, y: 7 }, scaleX: 1, scaleY: 1, rotate: 0 });
	});

	test("clips can't go round in a circle", () => {
		const chained = tie(timeline(clip("a"), clip("b"), clip("c")), "a", "b");
		expect(() => tie(chained, "b", "a")).toThrow("already moves with");
		expect(() => tie(tie(chained, "b", "c"), "c", "a")).toThrow("already moves with");
		expect(() => tie(chained, "a", "a")).toThrow("itself");
		// A damaged project must still open.
		const rest = { position: { x: 0, y: 0 }, scaleX: 1, scaleY: 1, rotate: 0 };
		const loop = timeline(clip("a", { parent: { to: { id: "b", family: "b" }, rest } }), clip("b", { params: params({ x: 5 }), parent: { to: { id: "a", family: "a" }, rest } }));
		expect(Number.isFinite(pose(loop, "a", 1).position.x)).toBe(true);
	});

	test("says what is wrong", () => {
		const apart = timeline(clip("a", { duration: s(2) }), clip("b", { startTime: s(5), duration: s(2) }));
		expect(() => tie(apart, "a", "b")).toThrow("isn't there at the same time");
		const nothing = timeline(clip("a"), clip("b", { params: params({ scale: 0 }) }));
		expect(() => tie(nothing, "a", "b")).toThrow("has no size");
	});

	test("before the parent starts and after it ends the child keeps still", () => {
		const longer = timeline(clip("child"), clip("parent", { startTime: s(2), duration: s(4), animations: { "transform.positionX": keys([0, 0], [4, 400]) } }));
		const tied = tie(longer, "child", "parent", 2);
		expect([0, 2, 4, 6, 9].map((time) => Math.round(pose(tied, "child", time).position.x))).toEqual([0, 0, 200, 400, 400]);
	});

	test("a cut through the parent changes nothing", () => {
		const tied = tie(tracks, "child", "parent", 3);
		const parent = byId(tied, "parent");
		const cut: SceneTracks = {
			...tied,
			main: { ...tied.main, elements: [{ ...parent, duration: s(4), animations: { "transform.positionX": keys([0, 0], [4, 400]) } }, { ...parent, id: "other", startTime: s(4), duration: s(6), animations: { "transform.positionX": keys([0, 400], [6, 1000]) } }] },
		};
		expect(pose(cut, "child", 8).position.x - pose(cut, "child", 2).position.x).toBeCloseTo(600, 6);
		expect(movedBy({ tracks: cut, clipId: "other" }).map(({ element }) => element.id)).toEqual(["child"]);
	});

	test("a clip and its own child chosen together: only the first is tied", () => {
		const chained = tie(timeline(clip("a"), clip("b"), clip("c")), "a", "b");
		const updates = planParent({ ...stage(chained), clipIds: ["a", "b"], parentId: "c", time: 0 });
		expect(updates.filter(({ patch }) => patch.parent).map(({ elementId }) => elementId)).toEqual(["b"]);
		expect(planParent({ ...stage(chained), clipIds: ["a"], parentId: "b", time: 0 })).toEqual([]);
	});
});

describe("letting go", () => {
	const times = [0, 1.7, 4, 7.3, 10];

	test("a still clip stays where it was taken, in plain settings", () => {
		const tied = tie(timeline(clip("child", { params: params({ x: 300, scale: 0.4, rotate: 20 }) }), clip("parent", { animations: moving })), "child", "parent");
		const before = pose(tied, "child", 6);
		const free = tie(tied, "child", null, 6);
		expectPose(pose(free, "child", 6), before);
		expectPose(pose(free, "child", 0), before);
		expect(byId(free, "child").animations).toBeUndefined();
		expect(byId(free, "child").parent).toBeUndefined();
	});

	/** What the child would do if the parent had stopped at that moment. */
	const frozen = (tied: SceneTracks, seconds: number): SceneTracks => {
		const { position, scaleX, scaleY, rotate } = pose(tied, "parent", seconds);
		return change(tied, [{ trackId: "main", elementId: "parent", patch: { animations: undefined, params: params({ x: position.x, y: position.y, scale: scaleX, scaleY, rotate }) } }]);
	};

	test("keyframes keep their number and easing when they only move and grow", () => {
		const eased: ElementAnimations = { "transform.positionX": { keys: keys([0, 0], [10, 100]).keys.map((key) => ({ ...key, segmentToNext: "bezier" as const, rightHandle: { dt: s(2), dv: 30 }, leftHandle: { dt: s(-2), dv: -5 } })) } };
		const shift: ElementAnimations = { "transform.positionX": keys([0, 0], [10, 1000]), "transform.scaleX": keys([0, 1], [10, 3]), "transform.scaleY": keys([0, 1], [10, 3]) };
		const tied = tie(timeline(clip("child", { animations: eased }), clip("parent", { animations: shift })), "child", "parent");
		const free = tie(tied, "child", null, 5);
		for (const time of times) expectPose(pose(free, "child", time), pose(frozen(tied, 5), "child", time), 4);
		expect((byId(free, "child").animations?.["transform.positionX"] as { keys: unknown[] }).keys.length).toBe(2);
	});

	test("movement that gets turned, and formulas, are worked out frame by frame", () => {
		const own: ElementAnimations = { "transform.positionX": keys([0, 0], [10, 500]), "transform.rotate": { keys: [], expression: "time * 100" } };
		const tied = tie(timeline(clip("child", { animations: own }), clip("parent", { animations: moving })), "child", "parent");
		const free = tie(tied, "child", null, 5);
		for (const time of times) {
			const [shown, wanted] = [pose(free, "child", time), pose(frozen(tied, 5), "child", time)];
			expect(Math.hypot(shown.position.x - wanted.position.x, shown.position.y - wanted.position.y)).toBeLessThan(0.6);
			expect(Math.cos(((shown.rotate - wanted.rotate) * Math.PI) / 180)).toBeGreaterThan(0.9999);
		}
		expect(Object.values(byId(free, "child").animations ?? {}).some((channel) => channel && "expression" in channel)).toBe(false);
	});

	test("tying it to something else keeps it in place too", () => {
		const tied = tie(timeline(clip("child", { params: params({ x: 300 }) }), clip("other", { params: params({ x: 9, rotate: 10 }) }), clip("parent", { animations: moving })), "child", "parent");
		expectPose(pose(tie(tied, "child", "other", 6), "child", 6), pose(tied, "child", 6));
	});
});

describe("when the parent goes away", () => {
	const scene = (id: string, tracks: SceneTracks): TScene => ({ id, name: id, isMain: true, tracks, bookmarks: [], createdAt: new Date(0), updatedAt: new Date(0) });
	const around = { canvas, mediaAssets: [file], fps: 30, time: s(6), openId: "scene" };
	const tied = tie(timeline(clip("child", { params: params({ x: 300 }) }), clip("parent", { animations: moving })), "child", "parent");
	const before = [scene("scene", tied)];

	test("the child stays where it was at the playhead", () => {
		const after = [scene("scene", { ...tied, main: { ...tied.main, elements: [] } })];
		expect(hasNewOrphans({ before, after })).toBe(true);
		const [{ tracks }] = settleOrphans({ ...around, before, after });
		expectPose(pose(tracks, "child", 6), pose(tied, "child", 6));
		expect(byId(tracks, "child").parent).toBeUndefined();
	});

	test("a clip that is put into another clip without its parent stays there as well", () => {
		const child = { ...byId(tied, "child"), startTime: s(0) };
		const after = [scene("scene", { ...tied, overlay: [] }), scene("inner", timeline(child))];
		const settled = settleOrphans({ ...around, before, after });
		expect(settled[0]).toBe(after[0]);
		expectPose(pose(settled[1].tracks, "child", 1), pose(tied, "child", 6));
	});

	test("half a parent is still a parent", () => {
		const parent = byId(tied, "parent");
		const after = [scene("scene", { ...tied, main: { ...tied.main, elements: [{ ...parent, id: "half", startTime: s(5), duration: s(5) }] } })];
		expect(hasNewOrphans({ before, after })).toBe(false);
	});

	test("other commands cost nothing", () => {
		expect(hasNewOrphans({ before, after: before })).toBe(false);
	});
});

describe("a controller", () => {
	const tracks = timeline(clip("a", { startTime: s(1), duration: s(3), params: params({ x: -300 }) }), clip("b", { startTime: s(2), duration: s(6), params: params({ x: 500, y: 100 }) }));

	test("lies over the clips, in the middle of them, for as long as they last", () => {
		const { tracks: next, controller } = planController({ ...stage(tracks), clipIds: ["a", "b"], time: s(2) });
		const element = byId(next, controller.elementId);
		expect(isController(element)).toBe(true);
		expect([element.startTime, element.duration]).toEqual([s(1), s(7)]);
		expect(pose(next, element.id, 2).position).toEqual({ x: 100, y: 50 });
		expect(next.overlay[0].id).toBe(controller.trackId);
		expect(movedBy({ tracks: next, clipId: element.id }).map(({ element: { id } }) => id)).toEqual(["a", "b"]);
		for (const id of ["a", "b"]) expectPose(pose(next, id, 3), pose(tracks, id, 3));
	});

	test("turning it turns the whole group", () => {
		const { tracks: next, controller } = planController({ ...stage(tracks), clipIds: ["a", "b"], time: s(2) });
		const turned = change(next, [{ ...controller, patch: { params: { ...byId(next, controller.elementId).params, "transform.rotate": 180 } } }]);
		expectPose(pose(turned, "a", 2), { position: { x: 500, y: 100 }, scaleX: 1, scaleY: 1, rotate: 180 }, 5);
	});
});

describe("moving several clips at once", () => {
	const ref = (elementId: string) => ({ trackId: `track-${elementId}`, elementId });
	const loose = timeline(clip("c"), clip("b"), clip("a"), clip("free"));
	const tie = (tracks: SceneTracks, id: string, parentId: string) => change(tracks, planParent({ ...stage(tracks), clipIds: [id], parentId, time: 0 }));
	const chain = tie(tie(loose, "b", "a"), "c", "b");

	test("only the clips that nothing else in the selection moves are left", () => {
		const left = (...ids: string[]) => leadersOf({ tracks: chain, clips: ids.map(ref) }).map(({ elementId }) => elementId);
		expect(left("c", "a", "free")).toEqual(["a", "free"]);
		expect(left("c", "b")).toEqual(["b"]);
		expect(left("c", "free")).toEqual(["c", "free"]);
		expect(left("c")).toEqual(["c"]);
	});

	test("a clip's own place becomes its place on the canvas", () => {
		const moved = change(chain, [{ trackId: "", elementId: "a", patch: { params: params({ x: 100, scale: 2 }) } }]);
		const own: Transform = { position: { x: 10, y: 5 }, scaleX: 1, scaleY: 1, rotate: 0 };
		const seen = (id: string) => shownPose({ ...stage(moved), time: 0, pose: own, element: placedClips(moved).find(({ element }) => element.id === id)?.element as TimelineElement });
		expectPose(seen("c"), { position: { x: 120, y: 10 }, scaleX: 2, scaleY: 2, rotate: 0 });
		expect(seen("free")).toBe(own);
	});
});
