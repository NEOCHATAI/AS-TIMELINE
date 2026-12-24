import { beforeAll, describe, expect, test } from "bun:test";
import { registerDefaultEffects } from "@/effects";
import type { Effect } from "@/effects/types";
import { registerDefaultMasks } from "@/masks";
import { rectangleMaskDefinition } from "@/masks/builtin/definitions/rectangle";
import { splitMaskDefinition } from "@/masks/builtin/definitions/split";
import type { MediaAsset } from "@/media/types";
import type { CanvasRenderer } from "@/services/renderer/canvas-renderer";
import { buildMaskLayers } from "@/services/renderer/compositor/mask-layers";
import { inPicture, onCanvas, stepsFor, withMovedEdge } from "@/services/renderer/compositor/mask-picture";
import type { TextureUploadDescriptor } from "@/services/renderer/compositor/types";
import { limitsKey, runsOf } from "@/services/renderer/fx/limited-effects";
import { GraphicNode } from "@/services/renderer/nodes/graphic-node";
import { resolveRenderTree } from "@/services/renderer/resolve";
import { buildScene } from "@/services/renderer/scene-builder";
import type { GraphicElement, SceneTracks, VideoElement } from "@/timeline";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";
import { cutsClip, isPlainMask, masksAt, masksOfEffect } from "../resolve";
import type { EllipseMask, FreeformPathMask, Mask, RectangleMask } from "../types";

const s = (seconds: number) => mediaTime({ ticks: Math.round(seconds * TICKS_PER_SECOND) });
const plain = { feather: 0, inverted: false, strokeColor: "#ffffff", strokeWidth: 0, strokeAlign: "center" as const };
const oval = ({ params, ...more }: Partial<Omit<EllipseMask, "params">> & { params?: Partial<EllipseMask["params"]> } = {}): EllipseMask => ({
	id: "oval",
	type: "ellipse",
	params: { ...plain, centerX: 0, centerY: 0, width: 0.5, height: 0.5, rotation: 0, scale: 1, ...params },
	...more,
});
const screen = { width: 1920, height: 1080, fps: { numerator: 30, denominator: 1 } } as CanvasRenderer;
const transform = { centerX: 960, centerY: 540, width: 800, height: 400, rotationDegrees: 0, flipX: false, flipY: false };

beforeAll(() => {
	registerDefaultMasks();
	registerDefaultEffects();
});

describe("what each mask is for", () => {
	test("old masks cut the clip, and one is drawn by the engine", () => {
		expect([cutsClip(oval()), isPlainMask(oval())]).toEqual([true, true]);
		expect(isPlainMask(oval({ params: { feather: 40, inverted: true } }))).toBe(true);
	});

	test("anything the engine can't do is drawn here", () => {
		for (const mask of [oval({ mode: "subtract" }), oval({ params: { expansion: -5 } }), oval({ params: { opacity: 0.5 } })]) expect(isPlainMask(mask)).toBe(false);
	});

	test("a pen mask that isn't closed yet does nothing", () => {
		const open: FreeformPathMask = { id: "pen", type: "freeform", params: { ...plain, path: [], closed: false, centerX: 0, centerY: 0, rotation: 0, scale: 1 } };
		expect(masksAt({ masks: [open, oval()], moment: null }).map(({ id }) => id)).toEqual(["oval"]);
		expect(masksAt({ masks: undefined, moment: null })).toEqual([]);
	});

	test("effects know the masks they stay inside of", () => {
		const masks = [oval({ id: "cut" }), oval({ id: "all", limits: "all" }), oval({ id: "one", limits: ["glow"] }), oval({ id: "gone", limits: ["deleted"] })];
		expect(masksOfEffect({ masks, effectId: "glow" })?.map(({ id }) => id)).toEqual(["all", "one"]);
		expect(masksOfEffect({ masks, effectId: "other" })?.map(({ id }) => id)).toEqual(["all"]);
		expect(masksOfEffect({ masks: [masks[0], masks[3]], effectId: "other" })).toBeUndefined();
	});
});

describe("drawing", () => {
	const layersFor = (...masks: Mask[]) => {
		const textures = new Map<string, TextureUploadDescriptor>();
		return { ...buildMaskLayers({ masks, renderer: screen, path: "root", transform, textures }), textures };
	};

	test("one plain mask leaves its soft edge to the engine, joined ones don't", () => {
		expect(layersFor(oval({ params: { feather: 30, inverted: true } })).mask).toEqual({ textureId: "root:mask", feather: 30, inverted: true });
		expect(layersFor(oval({ params: { feather: 30, inverted: true } }), oval({ id: "b", mode: "intersect" })).mask).toEqual({ textureId: "root:mask", feather: 0, inverted: false });
		expect(layersFor()).toMatchObject({ mask: null, strokeLayer: null });
	});

	test("every setting of every mask makes a new picture", () => {
		const hash = (...masks: Mask[]) => {
			const texture = layersFor(...masks).textures.get("root:mask");
			return texture?.kind === "rendered" ? texture.contentHash : null;
		};
		const looks = [
			hash(oval()),
			hash(oval({ params: { expansion: 4 } })),
			hash(oval({ params: { opacity: 0.4 } })),
			hash(oval(), oval({ id: "b" })),
			hash(oval(), oval({ id: "b", mode: "subtract" })),
			hash(oval(), oval({ id: "b", mode: "intersect" })),
		];
		expect(new Set(looks).size).toBe(looks.length);
	});

	test("lines are drawn for all masks that have one", () => {
		const { textures, strokeLayer } = layersFor(oval(), oval({ id: "b", params: { strokeWidth: 6 } }));
		expect(strokeLayer?.type).toBe("layer");
		expect(textures.has("root:mask-stroke")).toBe(true);
		expect(layersFor(oval()).strokeLayer).toBeNull();
	});

	test("a box grows by pixels on every side, until nothing is left", () => {
		const box = { width: 800, height: 400 };
		const mask: RectangleMask = { ...oval({ params: { expansion: 20 } }), type: "rectangle" };
		const grown = withMovedEdge({ mask, box });
		expect(grown?.left).toBe(0);
		expect((grown?.mask as RectangleMask).params.width * box.width).toBeCloseTo(440, 6);
		expect((grown?.mask as RectangleMask).params.height * box.height).toBeCloseTo(240, 6);
		expect(withMovedEdge({ mask: { ...mask, params: { ...mask.params, expansion: -100 } }, box })).toBeNull();
		expect(rectangleMaskDefinition.renderer.grow).toBeDefined();
	});

	test("a split shows more when it grows, whichever way it is turned", () => {
		const size = { width: 800, height: 400 };
		const params = { ...plain, centerX: 0, centerY: 0, rotation: 90 };
		const grown = splitMaskDefinition.renderer.grow?.({ resolvedParams: params, by: 40, ...size });
		expect(grown?.centerX).toBeCloseTo(0, 6);
		expect(grown?.centerY).toBeCloseTo(-0.1, 6);
	});

	test("other shapes keep their settings, and their edge is moved in the picture", () => {
		expect(withMovedEdge({ mask: { ...oval({ params: { expansion: 9 } }), type: "heart" }, box: transform })?.left).toBe(9);
	});

	test("the clip's box lands where the clip is drawn", () => {
		const turned = onCanvas({ width: 1920, height: 1080, transform: { ...transform, rotationDegrees: 90, flipX: true } });
		const [a, b, c, d, e, f] = turned.matrix;
		const place = (x: number, y: number) => [Math.round(a * x + c * y + e), Math.round(b * x + d * y + f)];
		expect(place(400, 200)).toEqual([960, 540]);
		// Its left edge is flipped to the right, then turned to the bottom.
		expect(place(0, 200)).toEqual([960, 940]);
		expect(place(400, 0)).toEqual([1160, 540]);
	});

	test("a clip that is shown small gets a small mask for its effects, a large one no larger than its picture", () => {
		const small = inPicture({ width: 3840, height: 2160, box: { width: 480, height: 270 } });
		expect([small.width, small.height]).toEqual([480, 270]);
		expect(small.density).toBeCloseTo(1, 1);
		const large = inPicture({ width: 960, height: 540, box: { width: 1920, height: 1080 } });
		expect([large.width, large.height]).toEqual([960, 540]);
		expect(large.density).toBeCloseTo(0.5, 1);
	});

	test("the steps to the nearest edge always reach far enough", () => {
		for (const reach of [0, 1, 3, 31, 32, 500, 1022]) {
			const steps = stepsFor(reach);
			expect(steps.at(-1)).toBe(1);
			expect(steps.reduce((sum, step) => sum + step, 0)).toBeGreaterThanOrEqual(reach);
		}
	});
});

describe("effects inside masks", () => {
	const effect = (id: string, type: string, params: Effect["params"] = {}): Effect => ({ id, type, params, enabled: true });
	const box = (more: Partial<GraphicElement>): GraphicElement => ({
		id: "g",
		name: "g",
		type: "graphic",
		definitionId: "rectangle",
		startTime: s(0),
		duration: s(5),
		trimStart: s(0),
		trimEnd: s(0),
		params: {},
		...more,
	});
	const track = { name: "", muted: false, hidden: false };
	const tracksWith = (element: GraphicElement): SceneTracks => ({
		overlay: [{ ...track, id: "a", type: "graphic", elements: [element] }],
		main: { ...track, id: "main", type: "video", elements: [] },
		audio: [],
	});
	const build = (tracks: SceneTracks, mediaAssets: MediaAsset[] = []) =>
		buildScene({ tracks, mediaAssets, duration: s(5), canvasSize: { width: 1920, height: 1080 }, background: { type: "color", color: "#000000" } });
	const resolvedOf = async (root: ReturnType<typeof build>) => {
		await resolveRenderTree({ node: root, renderer: screen, time: s(1) });
		return (root.children.find((node) => node instanceof GraphicNode) as GraphicNode).resolved;
	};

	test("without such a mask nothing changes", async () => {
		const resolved = await resolvedOf(build(tracksWith(box({ effects: [effect("b", "blur", { intensity: 40 }), effect("g", "sharpen")], masks: [oval()] }))));
		expect(resolved?.effectPasses.length).toBe(1);
		expect(resolved?.gpuEffects.map(({ type, within }) => [type, within])).toEqual([["sharpen", undefined]]);
		expect(resolved?.masks.map(({ id }) => id)).toEqual(["oval"]);
	});

	test("a limited blur runs with the other effects, as strong as before", async () => {
		const masks = [oval({ id: "face", limits: ["b"] }), oval({ id: "cut" })];
		const resolved = await resolvedOf(build(tracksWith(box({ effects: [effect("b", "blur", { intensity: 40 }), effect("g", "sharpen")], masks }))));
		expect(resolved?.effectPasses).toEqual([]);
		expect(resolved?.gpuEffects.map(({ type, within }) => [type, within?.map(({ id }) => id)])).toEqual([["blur-smooth", ["face"]], ["sharpen", undefined]]);
		// Both blur by a fifth of the setting on a picture of 1080 lines; "blur-smooth" counts its radius twice.
		expect(resolved?.gpuEffects[0].params.radius).toBeCloseTo(16, 6);
		expect(resolved?.masks.map(({ id }) => id)).toEqual(["cut"]);
	});

	test("works inside a compound clip", async () => {
		const inner = tracksWith(box({ effects: [effect("g", "sharpen")], masks: [oval({ limits: "all" })] }));
		const compound: MediaAsset = { id: "scene:1", name: "c", type: "video", file: new File([], "c"), width: 1920, height: 1080, duration: 5, nested: { sceneId: "1", tracks: inner, isMulticam: false } };
		const clip: VideoElement = { id: "c", name: "c", type: "video", mediaId: "scene:1", startTime: s(0), duration: s(5), trimStart: s(0), trimEnd: s(0), params: {} };
		const root = build({ overlay: [], main: { ...track, id: "main", type: "video", elements: [clip] }, audio: [] }, [compound]);
		const { nested } = root.children[1].params as { nested: ReturnType<typeof build> };
		expect((await resolvedOf(nested))?.gpuEffects[0].within?.length).toBe(1);
	});

	test("neighbours with the same masks run together, in their order", () => {
		const one = [oval()];
		const list = [
			{ type: "a", params: {}, time: 0 },
			{ type: "b", params: {}, time: 0, within: one },
			{ type: "c", params: {}, time: 0, within: [oval()] },
			{ type: "d", params: {}, time: 0 },
		];
		expect(runsOf(list).map(({ effects }) => effects.map(({ type }) => type).join(""))).toEqual(["a", "bc", "d"]);
		expect(limitsKey({ effects: [list[0]], width: 10, height: 10, box: { width: 5, height: 5 } })).toBe("");
		expect(limitsKey({ effects: list, width: 10, height: 10, box: { width: 5, height: 5 } })).not.toBe("");
	});
});
