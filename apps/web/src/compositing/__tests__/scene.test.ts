import { describe, expect, test } from "bun:test";
import type { MediaAsset } from "@/media/types";
import { buildScene } from "@/services/renderer/scene-builder";
import type { CanvasRenderer } from "@/services/renderer/canvas-renderer";
import { GraphicNode } from "@/services/renderer/nodes/graphic-node";
import { resolveRenderTree } from "@/services/renderer/resolve";
import { getVisibleElementsWithBounds } from "@/preview/element-bounds";
import { hitTest } from "@/preview/hit-test";
import { CONTROLLER_ID } from "../controller";
import { carry } from "../pose";
import { planController } from "../plan-controller";
import { rigOf } from "../plan-parent";
import type { AnyBaseNode } from "@/services/renderer/nodes/base-node";
import type { GraphicElement, SceneTracks, TextElement, VideoElement } from "@/timeline";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";
import type { CompositingFields } from "../types";

const s = (seconds: number) => mediaTime({ ticks: Math.round(seconds * TICKS_PER_SECOND) });
const base = (id: string, start: number, duration: number) => ({ id, name: id, startTime: s(start), duration: s(duration), trimStart: s(0), trimEnd: s(0) });
const video = (id: string, start: number, duration: number, more: Partial<VideoElement> & CompositingFields = {}): VideoElement => ({ ...base(id, start, duration), type: "video", mediaId: "file", params: {}, ...more });
const text = (id: string, start: number, duration: number, more: Partial<TextElement> & CompositingFields = {}): TextElement => ({ ...base(id, start, duration), type: "text", params: { content: id }, ...more });
const track = { name: "", muted: false, hidden: false };
const file: MediaAsset = { id: "file", name: "file", type: "video", file: new File([], "a.mp4"), url: "blob:a", width: 1920, height: 1080, duration: 10 };
const scene = (tracks: SceneTracks, mediaAssets: MediaAsset[] = [file]) =>
	buildScene({ tracks, mediaAssets, duration: s(10), canvasSize: { width: 1920, height: 1080 }, background: { type: "color", color: "#000000" } });
const nameOf = (node: AnyBaseNode) => {
	const params = node.params as { id?: string; owner?: string } | undefined;
	return params?.id ?? params?.owner;
};
const inside = { matte: { mode: "alpha" as const } };

describe("stencils in the picture", () => {
	const tracks: SceneTracks = {
		overlay: [{ ...track, id: "titles", type: "text", elements: [text("t", 0, 4), text("free", 6, 2)] }],
		main: { ...track, id: "main", type: "video", elements: [video("v", 0, 5, inside)] },
		audio: [],
	};

	test("the title is there for the video, but not by itself", () => {
		const root = scene(tracks);
		expect(root.children.map(nameOf)).toEqual([undefined, "v", "t", "free"]);
		expect([...root.stencils].map(nameOf)).toEqual(["t"]);
		const [[node, matte]] = [...root.mattes];
		expect([nameOf(node), matte.mode, matte.stencils.map(nameOf)]).toEqual(["v", "alpha", ["t"]]);
	});

	test("a hidden title still cuts out the video, other hidden clips stay away", () => {
		const hidden = scene({ ...tracks, overlay: [{ ...track, id: "titles", type: "text", hidden: true, elements: [text("t", 0, 4), text("free", 6, 2)] }] });
		expect(hidden.children.map(nameOf)).toEqual([undefined, "v", "t"]);
	});

	test("works inside a compound clip", () => {
		const compound: MediaAsset = { ...file, id: "scene:1", url: undefined, nested: { sceneId: "1", tracks, isMulticam: false } };
		const outer: SceneTracks = { overlay: [], main: { ...track, id: "main", type: "video", elements: [video("c", 0, 5, { mediaId: "scene:1" })] }, audio: [] };
		const [, clip] = scene(outer, [file, compound]).children;
		const { nested } = clip.params as { nested: ReturnType<typeof scene> };
		expect([...nested.stencils].map(nameOf)).toEqual(["t"]);
	});

	test("a timeline without stencils is built as before", () => {
		const root = scene({ ...tracks, main: { ...tracks.main, elements: [video("v", 0, 5)] } });
		expect([root.mattes.size, root.stencils.size, root.children.length]).toEqual([0, 0, 4]);
	});
});

const screen = { width: 1920, height: 1080, fps: { numerator: 30, denominator: 1 } } as CanvasRenderer;

describe("clips that move with another one", () => {
	const canvas = { width: 1920, height: 1080 };
	const box = (id: string, x: number, more: Partial<GraphicElement> = {}): GraphicElement => ({
		...base(id, 0, 10),
		type: "graphic",
		definitionId: "rectangle",
		params: { "transform.positionX": x, "transform.positionY": 0, "transform.scaleX": 0.2, "transform.scaleY": 0.2, "transform.rotate": 0 },
		...more,
	});
	const loose: SceneTracks = {
		overlay: [
			{ ...track, id: "a", type: "graphic", elements: [box("a", -300, { params: { ...box("a", -300).params, "motion.in": "slide-left" } })] },
			{ ...track, id: "b", type: "graphic", elements: [box("b", 300)] },
		],
		main: { ...track, id: "main", type: "video", elements: [] },
		audio: [],
	};
	const planned = planController({ tracks: loose, canvas, mediaAssets: [], fps: 30, clipIds: ["a", "b"], time: s(5) });
	const [top, ...rest] = planned.tracks.overlay;
	const steered: SceneTracks = {
		...planned.tracks,
		overlay: [
			{
				...top,
				elements: top.elements.map((element) => ({
					...element,
					params: { ...element.params, "transform.positionY": 40, "transform.scaleX": 0.5, "transform.scaleY": 0.5, "transform.rotate": 30 },
				})),
			} as typeof top,
			...rest,
		],
	};

	test("what is drawn, the frame around it and the rig all agree, and the controller isn't drawn", async () => {
		const root = scene(steered);
		const nodes = root.children.filter((node) => node instanceof GraphicNode);
		expect(nodes.length).toBe(2);
		const rig = rigOf({ tracks: steered, canvas, mediaAssets: [] });
		for (const seconds of [0.2, 5]) {
			await resolveRenderTree({ node: root, renderer: screen, time: s(seconds) });
			const drawn = nodes.map((node) => node.resolved?.transform);
			const wanted = ["b", "a"].map((id) => rig.poseOf({ element: steered.overlay.flatMap(({ elements }) => elements).find((element) => element.id === id) as GraphicElement, time: s(seconds) }));
			expect(drawn).toEqual(wanted);
		}
		const bounds = getVisibleElementsWithBounds({ tracks: steered, currentTime: s(5), canvasSize: canvas, mediaAssets: [] });
		const b = bounds.find(({ elementId }) => elementId === "b");
		// Twice as large, a sixth of a half turn further, 40 lower.
		expect(b?.bounds.cx).toBeCloseTo(960 + 600 * Math.cos(Math.PI / 6), 4);
		expect(b?.bounds.cy).toBeCloseTo(540 + 40 + 600 * Math.sin(Math.PI / 6), 4);
		expect([b?.bounds.width, b?.bounds.rotation].map((value) => Math.round(value ?? 0))).toEqual([Math.round(1080 * 0.4), 30]);
		expect(b?.carriedBy && carry({ by: b.carriedBy, pose: { position: { x: 300, y: 0 }, scaleX: 1, scaleY: 1, rotate: 0 } }).position.x).toBeCloseTo(600 * Math.cos(Math.PI / 6), 4);
	});

	test("only controllers are left out: shapes and animations are drawn", () => {
		const drawn = scene({ ...loose, overlay: [{ ...track, id: "a", type: "graphic", elements: [box("shape", 0), box("moving", 0, { definitionId: "lottie" }), box("steer", 0, { definitionId: CONTROLLER_ID })] }] });
		expect(drawn.children.flatMap((node) => (node instanceof GraphicNode ? [node.params.definitionId] : [])).toSorted()).toEqual(["lottie", "rectangle"]);
	});

	test("a click goes past the controller", () => {
		const covered: SceneTracks = { ...steered, main: { ...steered.main, elements: [video("v", 0, 10)] } };
		const elementsWithBounds = getVisibleElementsWithBounds({ tracks: covered, currentTime: s(5), canvasSize: canvas, mediaAssets: [file] });
		expect(hitTest({ canvasX: 960, canvasY: 580, elementsWithBounds })?.elementId).toBe("v");
		expect(elementsWithBounds.some(({ elementId }) => elementId === planned.controller.elementId)).toBe(true);
	});

	test("works inside a compound clip", async () => {
		const compound: MediaAsset = { ...file, id: "scene:1", url: undefined, nested: { sceneId: "1", tracks: steered, isMulticam: false } };
		const outer: SceneTracks = { overlay: [], main: { ...track, id: "main", type: "video", elements: [video("c", 0, 5, { mediaId: "scene:1" })] }, audio: [] };
		const [, clip] = scene(outer, [compound]).children;
		const { nested } = clip.params as { nested: ReturnType<typeof scene> };
		await resolveRenderTree({ node: nested, renderer: screen, time: s(5) });
		expect((nested.children[0] as GraphicNode).resolved?.transform.position.y).toBeCloseTo(40 + 300, 4);
	});
});
