import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import type { EditorCore } from "@/core";
import { useFollowStore } from "@/follow/follow-store";
import { registerDefaultMasks } from "@/masks";
import type { SceneTracks, TimelineElement, VideoElement } from "@/timeline";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";
import { activeMaskOf } from "../active-mask";
import { addMask, changeMask, maskTarget, tieMaskToTarget, untieMask } from "../actions";
import { filmedMoment, maskAt } from "../follow-path";
import type { EllipseMask, Mask } from "../types";

const s = (seconds: number) => mediaTime({ ticks: Math.round(seconds * TICKS_PER_SECOND) });
const base = { startTime: s(0), duration: s(4), trimStart: s(0), trimEnd: s(0), params: {} };
const video = (more: Partial<VideoElement> = {}): VideoElement => ({ ...base, id: "v", name: "v", type: "video", mediaId: "file", ...more });
const media = [{ id: "file", width: 1920, height: 1080 }];
const target = {
	mediaId: "file",
	box: { x: 0.2, y: 0.3, width: 0.1, height: 0.2 },
	track: { samples: Array.from({ length: 121 }, (_, i) => ({ time: i / 30, x: 0.25 + i / 400, y: 0.4, scale: 1 + i / 240, rotation: 0, confidence: 1 })) },
};

/** A timeline that takes changes the way the editor does, and counts the steps to undo. */
function openTimeline(...elements: TimelineElement[]) {
	let tracks = { overlay: [], main: { id: "main", name: "", type: "video", muted: false, hidden: false, elements }, audio: [] } as unknown as SceneTracks;
	let steps = 0;
	const editor = {
		scenes: { getActiveScene: () => ({ tracks }) },
		media: { getAssets: () => media },
		playback: { getCurrentTime: () => s(1) },
		project: { getActive: () => ({ settings: { canvasSize: { width: 1920, height: 1080 } } }) },
		timeline: {
			updateElements: ({ updates }: { updates: Array<{ elementId: string; patch: Partial<TimelineElement> }> }) => {
				steps++;
				const next = tracks.main.elements.map((element) => updates.filter(({ elementId }) => elementId === element.id).reduce((all, { patch }) => ({ ...all, ...patch }) as TimelineElement, element as TimelineElement));
				tracks = { ...tracks, main: { ...tracks.main, elements: next } } as SceneTracks;
			},
		},
	} as unknown as EditorCore;
	const clip = () => tracks.main.elements[0] as VideoElement;
	return { editor, clip, masks: (): Mask[] => clip().masks ?? [], steps: () => steps };
}
const lies = (clip: VideoElement, mask: Mask, seconds: number) => maskAt({ mask, moment: filmedMoment({ element: clip, mediaAssets: media, time: s(seconds) }) }).params as EllipseMask["params"];

beforeAll(registerDefaultMasks);
afterEach(() => useFollowStore.setState({ targets: {} }));

describe("a clip's masks", () => {
	test("more are added behind the ones there are, each in one step", () => {
		const { editor, masks, steps } = openTimeline(video());
		const first = addMask({ editor, clipId: "v", type: "ellipse" });
		const second = addMask({ editor, clipId: "v", type: "rectangle", change: { mode: "subtract", params: { width: 0.2, expansion: 9000, opacity: 0.5 } } });
		expect(masks().map(({ id }) => id)).toEqual([first, second]);
		expect(masks()[1]).toMatchObject({ mode: "subtract", params: { width: 0.2, expansion: 500, opacity: 0.5 } });
		expect(steps()).toBe(2);
	});

	test("a mask can keep effects inside it, and go back to cutting", () => {
		const { editor, masks } = openTimeline(video({ effects: [{ id: "glow", type: "glow", params: {}, enabled: true }] }));
		const maskId = addMask({ editor, clipId: "v", type: "ellipse", change: { limits: ["glow"] } });
		expect(masks()[0].limits).toEqual(["glow"]);
		changeMask({ editor, clipId: "v", maskId, change: { limits: null } });
		expect(masks()[0].limits).toBeUndefined();
		expect(() => changeMask({ editor, clipId: "v", maskId, change: { limits: ["gone"] } })).toThrow("on this clip");
	});

	test("says what is wrong", () => {
		const { editor, steps } = openTimeline(video());
		const maskId = addMask({ editor, clipId: "v", type: "ellipse" });
		const change = (params: Record<string, number | string>) => () => changeMask({ editor, clipId: "v", maskId, change: { params } });
		expect(change({ size: 3 })).toThrow('no setting "size"');
		expect(change({ width: "wide" })).toThrow("has to be a number");
		expect(change({ strokeAlign: "left" })).toThrow("inside, center, outside");
		expect(() => changeMask({ editor, clipId: "v", maskId: "gone", change: {} })).toThrow("isn't on this clip");
		expect(() => addMask({ editor, clipId: "gone", type: "ellipse" })).toThrow("isn't on this timeline");
		expect(() => tieMaskToTarget({ editor, clipId: "v", maskId })).toThrow("under Track first");
		expect(steps()).toBe(1);
		const { editor: titles } = openTimeline({ ...base, id: "v", name: "t", type: "text" } as TimelineElement);
		expect(() => addMask({ editor: titles, clipId: "v", type: "ellipse" })).toThrow("Only videos, pictures and shapes");
	});
});

describe("masks on something that was followed", () => {
	test("cut it out: an oval around the box that goes along", () => {
		useFollowStore.setState({ targets: { v: target } });
		const { editor, clip, masks, steps } = openTimeline(video());
		maskTarget({ editor, clipId: "v", purpose: "cut" });
		const [mask] = masks();
		expect([mask.type, mask.limits, steps()]).toEqual(["ellipse", undefined, 1]);
		for (const seconds of [0, 1, 3]) {
			const { centerX, centerY, width, height } = lies(clip(), mask, seconds);
			const growth = 1 + (seconds * 30) / 240;
			expect(centerX + 0.5).toBeCloseTo(0.25 + (seconds * 30) / 400, 3);
			expect(centerY + 0.5).toBeCloseTo(0.4, 3);
			expect(width).toBeCloseTo(0.12 * growth, 2);
			expect(height).toBeCloseTo(0.24 * growth, 2);
		}
	});

	test("limit effects to it: with a soft edge, and the clip stays whole", () => {
		useFollowStore.setState({ targets: { v: target } });
		const { editor, masks } = openTimeline(video());
		maskTarget({ editor, clipId: "v", purpose: "effects" });
		expect(masks()[0].limits).toBe("all");
		expect(masks()[0].params.feather).toBeGreaterThan(5);
	});

	test("tied, changed and let go, a mask never jumps at the playhead", () => {
		useFollowStore.setState({ targets: { v: target } });
		const { editor, clip, masks } = openTimeline(video());
		const maskId = addMask({ editor, clipId: "v", type: "ellipse", change: { params: { centerX: 0.1 } } });
		const start = lies(clip(), masks()[0], 1);
		const args = { editor, clipId: "v", maskId };
		const isStill = () => {
			const now = lies(clip(), masks()[0], 1);
			for (const key of ["centerX", "centerY", "width", "height"] as const) expect(now[key]).toBeCloseTo(start[key], 9);
		};
		tieMaskToTarget(args);
		isStill();
		expect(lies(clip(), masks()[0], 3).centerX).not.toBeCloseTo(start.centerX, 2);
		changeMask({ ...args, change: { withSize: false } });
		isStill();
		expect(lies(clip(), masks()[0], 3).width).toBeCloseTo(start.width, 9);
		untieMask(args);
		isStill();
		expect(masks()[0].path).toBeUndefined();
		expect(lies(clip(), masks()[0], 3).centerX).toBeCloseTo(start.centerX, 9);
	});

	test("settings count where the playhead is", () => {
		useFollowStore.setState({ targets: { v: target } });
		const { editor, clip, masks } = openTimeline(video());
		const maskId = maskTarget({ editor, clipId: "v", purpose: "cut", time: s(0) });
		changeMask({ editor, clipId: "v", maskId, change: { params: { centerX: 0.3 } }, time: s(3) });
		expect(lies(clip(), masks()[0], 3).centerX).toBeCloseTo(0.3, 9);
		expect(lies(clip(), masks()[0], 0).centerX).toBeLessThan(0.3);
	});

	test("a target from other footage doesn't count", () => {
		useFollowStore.setState({ targets: { v: { ...target, mediaId: "old" } } });
		const { editor } = openTimeline(video());
		expect(() => maskTarget({ editor, clipId: "v", purpose: "cut" })).toThrow("under Track first");
	});
});

test("the handles belong to the points that are picked, then to the mask that was used last", () => {
	const masks = ["a", "b", "c"].map((id) => ({ id })) as Mask[];
	const points = { trackId: "t", elementId: "v", maskId: "c", pointIds: ["p"] };
	const active = (options: Partial<Parameters<typeof activeMaskOf>[0]>) => activeMaskOf({ clipId: "v", masks, chosen: {}, points: null, ...options })?.id;
	expect(active({})).toBe("a");
	expect(active({ chosen: { v: "b" } })).toBe("b");
	expect(active({ chosen: { v: "gone" } })).toBe("a");
	expect(active({ chosen: { v: "b" }, points })).toBe("c");
	expect(active({ chosen: { v: "b" }, points: { ...points, elementId: "other" } })).toBe("b");
	expect(active({ masks: [] })).toBeUndefined();
});
