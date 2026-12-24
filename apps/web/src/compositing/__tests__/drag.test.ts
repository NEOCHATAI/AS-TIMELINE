import { describe, expect, test } from "bun:test";
import type { PointerEvent } from "react";
import type { MediaAsset } from "@/media/types";
import { getVisibleElementsWithBounds } from "@/preview/element-bounds";
import { PreviewInteractionController } from "@/preview/controllers/preview-interaction-controller";
import { TransformHandleController } from "@/preview/controllers/transform-handle-controller";
import type { ParamValues } from "@/params";
import type { SceneTracks, TimelineElement, VideoElement, VisualElement } from "@/timeline";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";
import { placedClips, type ClipUpdate } from "../clips";
import { planParent, rigOf } from "../plan-parent";

const s = (seconds: number) => mediaTime({ ticks: seconds * TICKS_PER_SECOND });
const canvas = { width: 1920, height: 1080 };
const file: MediaAsset = { id: "file", name: "file", type: "video", file: new File([], "a.mp4"), url: "blob:a", width: 1920, height: 1080, duration: 10 };
const place = ({ x = 0, y = 0, scale = 1, scaleX = scale, rotate = 0 } = {}): ParamValues => ({
	"transform.positionX": x,
	"transform.positionY": y,
	"transform.scaleX": scaleX,
	"transform.scaleY": scale,
	"transform.rotate": rotate,
});
const clip = (id: string, params: ParamValues): VideoElement => ({ id, name: id, type: "video", mediaId: "file", startTime: s(0), duration: s(10), trimStart: s(0), trimEnd: s(0), params });
type Patches = readonly { elementId: string; patch: object }[];
const change = (tracks: SceneTracks, patches: Patches): SceneTracks => {
	const apply = <T extends SceneTracks["main"] | SceneTracks["overlay"][number]>(track: T): T =>
		({ ...track, elements: track.elements.map((element) => patches.filter(({ elementId }) => elementId === element.id).reduce((next, { patch }) => ({ ...next, ...patch }), element as object)) }) as T;
	return { overlay: tracks.overlay.map(apply), main: apply(tracks.main), audio: [] };
};

/** A small clip that moves with a large one which was then given other settings. */
function scene({ child, parent }: { child: ParamValues; parent: ParamValues }) {
	const loose: SceneTracks = {
		overlay: [{ id: "top", name: "", type: "video", muted: false, hidden: false, elements: [clip("child", child)] }],
		main: { id: "main", name: "", type: "video", muted: false, hidden: false, elements: [clip("parent", place())] },
		audio: [],
	};
	const stage = { canvas, mediaAssets: [file] };
	const tie: ClipUpdate[] = planParent({ tracks: loose, ...stage, fps: 30, clipIds: ["child"], parentId: "parent", time: 0 });
	let tracks = change(change(loose, tie), [{ elementId: "parent", patch: { params: parent } }]);
	const start = tracks;
	let touched: string[] = [];
	let [isShift, lines] = [true, 0];
	const find = (id: string) => placedClips(tracks).find(({ element }) => element.id === id)?.element as VisualElement;
	const deps = {
		viewport: { screenToCanvas: ({ clientX, clientY }: { clientX: number; clientY: number }) => ({ x: clientX, y: clientY }), screenPixelsToLogicalThreshold: () => ({ x: 8, y: 8 }) },
		input: { isShiftHeld: () => isShift },
		scene: { getSelectedElements: () => selected, getTracks: () => tracks, getCurrentTime: () => 0, getMediaAssets: () => [file], getCanvasSize: () => canvas },
		selection: { getSelected: () => selected, setSelected: () => {}, clearSelection: () => {} },
		timeline: {
			getElementsWithTracks: ({ elements }: { elements: readonly { elementId: string }[] }) => elements.map(({ elementId }) => ({ track: elementId === "child" ? tracks.overlay[0] : tracks.main, element: find(elementId) as TimelineElement })),
			previewElements: (updates: readonly { elementId: string; updates: object }[]) => {
				touched = updates.map(({ elementId }) => elementId);
				tracks = change(start, updates.map(({ elementId, updates: patch }) => ({ elementId, patch })));
			},
			commitPreview: () => {},
			discardPreview: () => {},
		},
		playback: { getIsPlaying: () => false, subscribe: () => () => {} },
		preview: { isMaskMode: () => false, onSnapLinesChange: (found: unknown[]) => void (lines = found.length) },
	};
	let selected = [{ trackId: "top", elementId: "child" }];
	const target = { setPointerCapture() {}, hasPointerCapture: () => false, releasePointerCapture() {} };
	const at = ({ x, y }: { x: number; y: number }) => ({ clientX: x, clientY: y, button: 0, pointerId: 1, currentTarget: target, stopPropagation() {}, type: "pointermove" }) as unknown as PointerEvent;
	const pose = (id = "child") => rigOf({ tracks, ...stage }).poseOf({ element: find(id), time: 0 });
	const frame = () => {
		const found = getVisibleElementsWithBounds({ tracks, currentTime: 0, canvasSize: canvas, mediaAssets: [file] }).find(({ elementId }) => elementId === "child");
		if (!found) throw new Error("no frame");
		return found.bounds;
	};
	return {
		at,
		pose,
		frame,
		touched: () => touched,
		lines: () => lines,
		snapping: () => void (isShift = false),
		selectBoth: () => void (selected = [...selected, { trackId: "main", elementId: "parent" }]),
		drag: new PreviewInteractionController({ depsRef: { current: deps } } as never),
		handles: new TransformHandleController({ depsRef: { current: deps } } as never),
	};
}
/** A spot on the frame: 1, 1 is the lower right corner. `grow` goes beyond it. */
const spot = ({ cx, cy, width, height, rotation }: ReturnType<ReturnType<typeof scene>["frame"]>, x: number, y: number, extra = 0) => {
	const angle = ((rotation + extra) * Math.PI) / 180;
	const [right, down] = [(x * width) / 2, (y * height) / 2];
	return { x: cx + right * Math.cos(angle) - down * Math.sin(angle), y: cy + right * Math.sin(angle) + down * Math.cos(angle) };
};

describe("moving a clip that moves with another one", () => {
	const turned = { child: place({ x: 200, y: 50, scale: 0.2 }), parent: place({ x: 60, y: -40, scale: 1.5, rotate: 90 }) };

	test("it follows the pointer", () => {
		const { at, drag, pose, frame } = scene(turned);
		const before = pose();
		const { cx, cy } = frame();
		drag.onPointerDown(at({ x: cx, y: cy }));
		drag.onPointerMove(at({ x: cx + 120, y: cy - 30 }));
		expect(pose().position.x).toBeCloseTo(before.position.x + 120, 6);
		expect(pose().position.y).toBeCloseTo(before.position.y - 30, 6);
	});

	test("it snaps to the middle of the canvas, not of the other clip", () => {
		const { at, drag, pose, frame, snapping, lines } = scene(turned);
		snapping();
		const { cx, cy } = frame();
		const { position } = pose();
		drag.onPointerDown(at({ x: cx, y: cy }));
		drag.onPointerMove(at({ x: cx - position.x + 3, y: cy - position.y - 3 }));
		expect(pose().position.x).toBeCloseTo(0, 6);
		expect(pose().position.y).toBeCloseTo(0, 6);
		expect(lines()).toBeGreaterThan(0);
	});

	test("dragging both moves it once", () => {
		const { at, drag, pose, frame, selectBoth, touched } = scene(turned);
		selectBoth();
		const before = { child: pose(), parent: pose("parent") };
		const { cx, cy } = frame();
		drag.onPointerDown(at({ x: cx, y: cy }));
		drag.onPointerMove(at({ x: cx + 80, y: cy }));
		expect(touched()).toEqual(["parent"]);
		expect(pose("parent").position.x).toBeCloseTo(before.parent.position.x + 80, 6);
		expect(pose().position.x).toBeCloseTo(before.child.position.x + 80, 6);
	});

	test("a corner and an edge stay under the pointer", () => {
		for (const grip of ["corner", "edge"] as const) {
			const { at, handles, frame, pose } = scene(turned);
			const before = frame();
			const { scaleY } = pose();
			if (grip === "corner") handles.onCornerPointerDown({ event: at(spot(before, 1, 1)), corner: "bottom-right" });
			else handles.onEdgePointerDown({ event: at(spot(before, 1, 0)), edge: "right" });
			handles.onPointerMove({ event: at(spot(before, 1.5, grip === "corner" ? 1.5 : 0)) } as never);
			expect(frame().width).toBeCloseTo(before.width * 1.5, 4);
			expect(pose().scaleY).toBeCloseTo(scaleY * (grip === "corner" ? 1.5 : 1), 6);
			expect(frame().cx).toBeCloseTo(before.cx, 6);
		}
	});

	test("it turns with the pointer, also when the other clip is mirrored", () => {
		for (const parent of [turned.parent, place({ scale: 1.5, scaleX: -1.5, rotate: 20 })]) {
			const { at, handles, frame } = scene({ ...turned, parent });
			const before = frame();
			handles.onRotationPointerDown({ event: at(spot(before, 0, 2)) });
			handles.onPointerMove({ event: at(spot(before, 0, 2, 30)) } as never);
			expect((((frame().rotation - before.rotation) % 360) + 360) % 360).toBeCloseTo(30, 4);
		}
	});
});
