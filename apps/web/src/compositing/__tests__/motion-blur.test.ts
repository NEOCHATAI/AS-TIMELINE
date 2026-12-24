import { describe, expect, test } from "bun:test";
import type { ScalarAnimationKey } from "@/animation/types";
import type { MediaAsset } from "@/media/types";
import type { CanvasRenderer } from "@/services/renderer/canvas-renderer";
import { GraphicNode } from "@/services/renderer/nodes/graphic-node";
import { resolveRenderTree } from "@/services/renderer/resolve";
import { buildScene } from "@/services/renderer/scene-builder";
import { cornersOf, motionTrail, type MotionTrail } from "@/services/renderer/space/motion-trail";
import { apply, invert, type Matrix3, placeCamera, placeClip } from "@/space/camera";
import { CAMERA_TYPE } from "@/space/camera-effect";
import { IS_3D_KEY } from "@/space/clip-params";
import type { GraphicElement, SceneTracks, TScene, VideoElement } from "@/timeline";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";
import { pictureTracks } from "../clips";
import { shutterAngleOf, shutterFor, withShutterAngle } from "../motion-blur";
import { createRig } from "../rig";
import type { CompositingFields } from "../types";

const s = (seconds: number) => mediaTime({ ticks: Math.round(seconds * TICKS_PER_SECOND) });
const canvas = { width: 1920, height: 1080 };
const frame = TICKS_PER_SECOND / 30;
const track = { name: "", muted: false, hidden: false };
const still = { "transform.positionX": 0, "transform.positionY": 0, "transform.scaleX": 0.2, "transform.scaleY": 0.2, "transform.rotate": 0 };
const keys = (points: Array<[number, number]>, segmentToNext: ScalarAnimationKey["segmentToNext"] = "linear"): { keys: ScalarAnimationKey[] } => ({
	keys: points.map(([time, value], index) => ({ id: `k${index}`, time: s(time), value, segmentToNext, tangentMode: "flat" })),
});
const box = (more: Partial<GraphicElement> & CompositingFields = {}): GraphicElement => ({
	id: "box",
	name: "box",
	type: "graphic",
	definitionId: "rectangle",
	startTime: s(0),
	duration: s(4),
	trimStart: s(0),
	trimEnd: s(0),
	params: still,
	...{ motionBlur: true },
	...more,
});
const timeline = (element: GraphicElement, more: Partial<SceneTracks["main"]> = {}): SceneTracks => ({
	overlay: [{ ...track, id: "top", type: "graphic", elements: [element] }],
	main: { ...track, id: "main", type: "video", elements: [], ...more },
	audio: [],
});
const flat: Matrix3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const quad = { centerX: 960, centerY: 540, width: 216, height: 216, rotationDegrees: 0, flipX: false, flipY: false };

/** The trail of a square of 216 pixels that lies in the middle at the moment that is shown. */
function trailAt({ element, seconds, angle = 180, isPreview = true }: { element: GraphicElement; seconds: number; angle?: number; isPreview?: boolean }): MotionTrail | null {
	const tracks = timeline(element);
	const rig = createRig({ tracks: pictureTracks(tracks), canvas, mediaAssets: [] });
	const open = shutterFor({ element, tracks, rig, angle, isPreview });
	if (!open) return null;
	const { position } = rig.poseOf({ element, time: s(seconds) });
	const centre = { ...quad, centerX: 960 + position.x, centerY: 540 + position.y };
	return motionTrail({ shutter: open({ time: s(seconds), frame }), canvas, corners: cornersOf(centre), place: () => flat });
}
/** Where a point of the clip's flat picture is at each border between steps. */
const pathOf = (trail: MotionTrail | null, x: number, y: number) =>
	(trail ?? []).map((back) => {
		// Larger numbers mean the same here, and are further from "squashed flat".
		const large = (back as Matrix3).map((value) => value * 1e4) as unknown as Matrix3;
		const [u, v, z] = apply(invert(large) as Matrix3, [x, y, 1]);
		return { x: u / z, y: v / z };
	});

describe("the blur of a moving clip", () => {
	const moving = box({ animations: { "transform.positionX": keys([[0, 0], [4, 1200]]) } }); // 10 pixels a frame

	test("goes half a frame long, with the frame in its middle", () => {
		const path = pathOf(trailAt({ element: moving, seconds: 2 }), 1560, 540);
		expect(path[0].x).toBeCloseTo(1557.5, 3);
		expect(path.at(-1)?.x).toBeCloseTo(1562.5, 3);
		expect(path.every(({ y }) => Math.abs(y - 540) < 1e-6)).toBe(true);
	});

	test("the shutter makes it longer", () => {
		const path = pathOf(trailAt({ element: moving, seconds: 2, angle: 360 }), 1560, 540);
		expect((path.at(-1)?.x ?? 0) - path[0].x).toBeCloseTo(10, 3);
	});

	test("takes more steps for the finished video than for the preview, and never too many", () => {
		const fast = box({ animations: { "transform.positionX": keys([[0, 0], [1, 6000]]) } }); // 100 pixels in half a frame
		const [preview, fine] = [true, false].map((isPreview) => (trailAt({ element: fast, seconds: 0.5, isPreview })?.length ?? 0) - 1);
		expect(preview).toBe(16);
		expect(fine).toBe(40);
		const faster = box({ animations: { "transform.rotate": keys([[0, 0], [1, 36_000]]) } });
		expect(trailAt({ element: faster, seconds: 0.5, isPreview: false })?.length).toBe(49);
	});

	test("turning and growing go around the clip's own middle", () => {
		const turning = box({ animations: { "transform.rotate": keys([[0, 0], [4, 1440]]) } }); // 12 degrees a frame
		const trail = trailAt({ element: turning, seconds: 2 });
		for (const point of pathOf(trail, 960, 540)) expect(Math.hypot(point.x - 960, point.y - 540)).toBeLessThan(1e-6);
		const [first] = pathOf(trail, 1060, 540);
		expect((Math.atan2(first.y - 540, first.x - 960) * 180) / Math.PI).toBeCloseTo(-3, 3);
		const growing = box({ animations: { "transform.scaleX": keys([[0, 0.2], [4, 12.2]]), "transform.scaleY": keys([[0, 0.2], [4, 12.2]]) } });
		const grown = pathOf(trailAt({ element: growing, seconds: 2 }), 1060, 540);
		expect(grown[0].x).toBeLessThan(1060);
		expect(grown.at(-1)?.x).toBeGreaterThan(1060);
	});

	test("motion presets, formulas and a clip it moves with count too", () => {
		const preset = box({ params: { ...still, "motion.in": "slide-left" } });
		expect(trailAt({ element: preset, seconds: 0.1 })).not.toBeNull();
		expect(trailAt({ element: preset, seconds: 3 })).toBeNull();
		const formula = box({ animations: { "transform.positionX": { keys: [], expression: "time * 300" } } });
		expect(trailAt({ element: formula, seconds: 1 })).not.toBeNull();
	});

	test("nothing happens to a clip that stands still or doesn't want it", () => {
		expect(trailAt({ element: box(), seconds: 1 })).toBeNull();
		expect(trailAt({ element: { ...moving, ...{ motionBlur: undefined } }, seconds: 1 })).toBeNull();
		const later = box({ animations: { "transform.positionX": keys([[2, 0], [4, 1200]]) } });
		expect(trailAt({ element: later, seconds: 1 })).toBeNull();
	});

	test("a jump leaves no smear, only what happens on this side of it", () => {
		const jumping = box({ animations: { "transform.positionX": keys([[0, 0], [1, 800], [4, 800]], "step") } });
		expect(trailAt({ element: jumping, seconds: 1 })).toBeNull();
		const after = box({ animations: { "transform.positionX": { keys: [...keys([[0, 0]], "step").keys, ...keys([[1, 800], [4, 2600]]).keys.map((key) => ({ ...key, id: `${key.id}b` }))] } } });
		const path = pathOf(trailAt({ element: after, seconds: 1 }), 1760, 540);
		expect(path[0].x).toBeCloseTo(1760, 3);
		expect(path.at(-1)?.x).toBeCloseTo(1765, 3);
	});

	test("the first frame only sees what comes after it", () => {
		const path = pathOf(trailAt({ element: moving, seconds: 0 }), 960, 540);
		expect(path[0].x).toBeCloseTo(960, 6);
		expect(path.at(-1)?.x).toBeCloseTo(962.5, 3);
	});

	test("a clip without any size draws nothing instead of flooding the picture", () => {
		const popping = box({ animations: { "transform.scaleX": keys([[0, 0], [1, 1]]), "transform.scaleY": keys([[0, 0], [1, 1]]) } });
		expect(trailAt({ element: popping, seconds: 0 })).toBeNull();
		expect(trailAt({ element: popping, seconds: 0.1 })?.every((back) => back !== null)).toBe(true);
	});

	test("a clip in space is blurred when only the camera moves", () => {
		const element = box({ params: { ...still, [IS_3D_KEY]: true } });
		const tracks: SceneTracks = {
			...timeline(element),
			overlay: [
				{
					...track,
					id: "camera",
					type: "effect",
					elements: [{ id: "cam", name: "", type: "effect", effectType: CAMERA_TYPE, startTime: s(0), duration: s(4), trimStart: s(0), trimEnd: s(0), params: {}, animations: { "params.x": keys([[0, 0], [4, 1200]]) } }],
				},
				...timeline(element).overlay,
			],
		};
		const open = shutterFor({ element, tracks, rig: createRig({ tracks: pictureTracks(tracks), canvas, mediaAssets: [] }), angle: 180 });
		const moment = open?.({ time: s(2), frame }).momentAt(s(2));
		expect(moment?.space).not.toBeNull();
		expect(moment?.camera?.x).toBeCloseTo(600, 3);
		const trail = open && motionTrail({
			shutter: open({ time: s(2), frame }),
			canvas,
			corners: cornersOf(quad),
			place: ({ space, camera }) => placeClip({ space: space ?? { rotateX: 0, rotateY: 0, depth: 0 }, pivot: { x: 960, y: 540 }, camera: placeCamera({ settings: camera, canvas }) }).forward,
		});
		const path = pathOf(trail, 960, 540);
		// The camera goes right, so the picture goes left.
		expect(path[0].x - (path.at(-1)?.x ?? 0)).toBeCloseTo(5, 2);
	});
});

describe("the shutter of the project", () => {
	const scene = (id: string, tracks: SceneTracks): TScene => ({ id, name: id, isMain: true, tracks, bookmarks: [], createdAt: new Date(0), updatedAt: new Date(0) });

	test("is 180 degrees until it is changed, and then the same on every timeline", () => {
		const scenes = [scene("a", timeline(box())), scene("b", timeline(box()))];
		expect(shutterAngleOf(scenes[0].tracks)).toBe(180);
		const changed = withShutterAngle({ scenes, angle: 90 });
		expect(changed.map(({ tracks }) => shutterAngleOf(tracks))).toEqual([90, 90]);
		expect(withShutterAngle({ scenes: changed, angle: 90 })[0]).toBe(changed[0]);
		expect(shutterAngleOf(timeline(box(), { ...{ shutterAngle: Number.NaN } }))).toBe(180);
	});

	const shutterIn = async (tracks: SceneTracks, seconds: number, mediaAssets: MediaAsset[] = []) => {
		const root = buildScene({ canvasSize: canvas, tracks, mediaAssets, duration: s(10), background: { type: "color", color: "transparent" }, isPreview: true });
		await resolveRenderTree({ node: root, renderer: { ...canvas, fps: { numerator: 30, denominator: 1 } } as CanvasRenderer, time: s(seconds) });
		return root;
	};

	test("reaches the clip that is drawn", async () => {
		const root = await shutterIn(timeline(box({ animations: { "transform.positionX": keys([[0, 0], [4, 1200]]) } }), { ...{ shutterAngle: 360 } }), 2);
		const { shutter } = (root.children[0] as GraphicNode).resolved ?? {};
		expect([shutter?.from, shutter?.to, shutter?.isPreview]).toEqual([s(2) - frame / 2, s(2) + frame / 2, true]);
	});

	test("inside a compound clip played at double speed, twice as much goes by", async () => {
		// Only asked for a place to draw later on; nothing is drawn here.
		globalThis.OffscreenCanvas ??= class {
			constructor(public width: number, public height: number) {}
		} as unknown as typeof OffscreenCanvas;
		const inside = timeline(box({ animations: { "transform.positionX": keys([[0, 0], [4, 1200]]) } }), { ...{ shutterAngle: 45 } });
		const file = (id: string): MediaAsset => ({ id, name: id, type: "video", file: new File([], "a.mp4"), width: 1920, height: 1080, duration: 4, nested: { sceneId: "1", tracks: inside, isMulticam: false } });
		const clip: VideoElement = { id: "c", name: "", type: "video", mediaId: "scene:1", startTime: s(0), duration: s(2), trimStart: s(0), trimEnd: s(0), params: {}, retime: { rate: 2 } };
		const root = await shutterIn({ overlay: [], main: { ...track, id: "main", type: "video", elements: [clip] }, audio: [] }, 1, [file("scene:1")]);
		const { nested } = root.children[0].params as { nested: ReturnType<typeof buildScene> };
		const { shutter } = (nested.children[0] as GraphicNode).resolved ?? {};
		expect(shutter?.now).toBe(s(2));
		// The outer timeline's 180 degrees, not the 45 in there.
		expect((shutter?.to ?? 0) - (shutter?.from ?? 0)).toBeCloseTo(frame, 0);
	});
});
