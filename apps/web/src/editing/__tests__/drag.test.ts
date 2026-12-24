import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { MouseEvent as ReactMouseEvent } from "react";
import type { EditorCore } from "@/core";
import type { ElementRef, SceneTracks, TimelineElement } from "@/timeline";
import {
	ElementInteractionController,
	type ElementInteractionDeps,
} from "@/timeline/controllers/element-interaction-controller";
import { type ResizeConfig, ResizeController } from "@/timeline/controllers/resize-controller";
import type { GroupResizeUpdate } from "@/timeline/group-resize";
import { BASE_TIMELINE_PIXELS_PER_SECOND } from "@/timeline/scale";
import type { SnapPoint } from "@/timeline/snapping";
import { applyTrim } from "../actions";
import { allTracks } from "../clips";
import { at, FPS, layout, openProject, picture, scene, seconds, sound, title, video } from "./open-project";

// The controllers only ask the page for mouse events.
type Listener = (event: { clientX: number; clientY: number }) => void;
const listeners = new Map<string, Set<Listener>>();
const page = {
	addEventListener: (type: string, listener: Listener) => {
		listeners.set(type, (listeners.get(type) ?? new Set()).add(listener));
	},
	removeEventListener: (type: string, listener: Listener) => listeners.get(type)?.delete(listener),
};
const send = (type: string, clientX = 0, clientY = 0) => {
	for (const listener of [...(listeners.get(type) ?? [])]) listener({ clientX, clientY });
};
const before = Object.getOwnPropertyDescriptor(globalThis, "document");
beforeAll(() => {
	Object.defineProperty(globalThis, "document", { value: page, configurable: true, writable: true });
});
afterAll(() => {
	if (before) Object.defineProperty(globalThis, "document", before);
	else Reflect.deleteProperty(globalThis, "document");
});

const px = (time: number) => time * BASE_TIMELINE_PIXELS_PER_SECOND;
const press = (keys: Partial<Record<"altKey" | "ctrlKey" | "shiftKey", boolean>> & { detail?: number }) =>
	({
		button: 0,
		clientX: 0,
		clientY: 0,
		altKey: false,
		ctrlKey: false,
		metaKey: false,
		shiftKey: false,
		stopPropagation: () => {},
		preventDefault: () => {},
		currentTarget: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
		...keys,
	}) as unknown as ReactMouseEvent;

let editor: EditorCore;
let snapPoint: SnapPoint | null;
let isShiftHeld: boolean;
let moves: number;
let selected: ElementRef[];

const preview = (updates: GroupResizeUpdate[]) =>
	editor.timeline.previewElements({
		updates: updates.map(({ patch, ...ref }) => ({ ...ref, updates: patch as Partial<TimelineElement> })),
	});
const find = (id: string) => {
	for (const track of allTracks(editor.scenes.getActiveScene().tracks)) {
		const element = track.elements.find((clip) => clip.id === id);
		if (element) return { track, element };
	}
	throw new Error(id);
};
const saved = () => layout(editor.scenes.getActiveScene().tracks);
const shown = () => layout(editor.timeline.getPreviewTracks() ?? editor.scenes.getActiveScene().tracks);

function dragger(tracks: SceneTracks) {
	editor = openProject({ tracks });
	const deps: ElementInteractionDeps = {
		viewport: {
			getZoomLevel: () => 1,
			getTracksScrollEl: () => ({ scrollLeft: 0, scrollTop: 0, getBoundingClientRect: () => ({ left: 0, top: 0 }) }) as HTMLDivElement,
			getTracksContainerEl: () => ({ getBoundingClientRect: () => ({ left: 0, top: 0 }) }) as HTMLDivElement,
			getHeaderEl: () => null,
		},
		input: { isShiftHeld: () => isShiftHeld },
		scene: { getTracks: () => editor.scenes.getActiveScene().tracks, getActiveFps: () => FPS },
		selection: {
			getSelected: () => selected,
			isSelected: ({ elementId }) => selected.some((ref) => ref.elementId === elementId),
			select: (refs) => {
				selected = [...refs];
			},
			handleClick: () => {},
			clearKeyframeSelection: () => {},
		},
		playback: { getCurrentTime: () => at(0), seek: () => {} },
		timeline: {
			moveElements: (args) => {
				moves++;
				editor.timeline.moveElements(args);
			},
		},		trim: { preview, discard: () => editor.timeline.discardPreview(), commit: (updates) => applyTrim({ editor, updates }) },
		snap: {
			isEnabled: () => true,
			onChange: (point) => {
				snapPoint = point;
			},
		},
	};
	return new ElementInteractionController({ depsRef: { current: deps } });
}

beforeEach(() => {
	listeners.clear();
	snapPoint = null;
	isShiftHeld = false;
	moves = 0;
	selected = [];
});

const film = () => scene({ main: [video("a", 0, 4), video("b", 4, 4, { from: 10 }), video("c", 8, 4, { from: 10 })] });

describe("dragging a clip", () => {
	test("with Alt slips it: the picture goes along with the mouse, in one undo step", () => {
		const controller = dragger(film());
		controller.onElementMouseDown({ event: press({ altKey: true }), ...find("b") });
		send("mousemove", px(2));
		expect(controller.isTrimming).toBe(true);
		expect(controller.view.kind).toBe("idle");
		expect(find("b").element.trimStart).toBe(at(10));
		send("mousemove", px(3));
		send("mouseup");
		expect(seconds(find("b").element.trimStart)).toBe(7);
		expect(saved()).toEqual({ a: [0, 4], b: [4, 8], c: [8, 12] });
		expect(selected.map(({ elementId }) => elementId)).toEqual(["b"]);
		expect(controller.isActive).toBe(false);
		editor.command.undo();
		expect(find("b").element.trimStart).toBe(at(10));
		expect(editor.command.canUndo()).toBe(false);
		expect(moves).toBe(0);
	});

	test("with Alt and Ctrl slides it, and the neighbours follow while dragging", () => {
		const controller = dragger(film());
		controller.onElementMouseDown({ event: press({ altKey: true, ctrlKey: true }), ...find("b") });
		send("mousemove", px(1));
		expect(shown()).toEqual({ a: [0, 5], b: [5, 9], c: [9, 12] });
		expect(saved()).toEqual({ a: [0, 4], b: [4, 8], c: [8, 12] });
		send("mouseup");
		expect(saved()).toEqual({ a: [0, 5], b: [5, 9], c: [9, 12] });
	});

	test("a slide snaps to other tracks, unless Shift is held", () => {
		const tracks = { ...film(), ...{ overlay: scene({ text: [title("t", 5, 2)] }).overlay } };
		const controller = dragger(tracks);
		controller.onElementMouseDown({ event: press({ altKey: true, ctrlKey: true }), ...find("b") });
		send("mousemove", px(1) - 3);
		expect(shown().b).toEqual([5, 9]);
		expect(snapPoint?.time).toBe(at(5));
		isShiftHeld = true;
		send("mousemove", px(1) - 6);
		expect(shown().b[0]).toBeLessThan(5);
		expect(snapPoint).toBeNull();
	});

	test("Escape puts everything back", () => {
		const controller = dragger(film());
		controller.onElementMouseDown({ event: press({ altKey: true, ctrlKey: true }), ...find("b") });
		send("mousemove", px(1));
		controller.cancel();
		expect(shown()).toEqual(saved());
		send("mouseup");
		expect(editor.command.canUndo()).toBe(false);
	});

	test("a photo has nothing to slip, so with Alt it just moves", () => {
		const controller = dragger(scene({ main: [picture("p", 0, 4)] }));
		controller.onElementMouseDown({ event: press({ altKey: true }), ...find("p") });
		send("mousemove", px(1));
		expect(controller.isTrimming).toBe(false);
		controller.cancel();
	});
});

describe("dragging linked clips", () => {
	const L = { linkId: "one" };
	const linked = () =>
		scene({
			video: [video("v", 20, 2)],
			main: [video("a", 0, 4), video("b", 4, 4, L), video("c", 8, 4, L)],
			audio: [sound("as", 0, 4), sound("bs", 4, 4, L)],
		});
	const OVER = 30;
	const MAIN = 100;
	const ids = () => selected.map(({ elementId }) => elementId).sort();
	const trackOf = (id: string) => find(id).track.id;

	test("moves them all in time, each on its own track", () => {
		const controller = dragger(linked());
		controller.onElementMouseDown({ event: press({}), ...find("b") });
		send("mousemove", px(6), MAIN);
		expect(ids()).toEqual(["b", "bs", "c"]);
		send("mouseup", px(6), MAIN);
		expect(saved()).toMatchObject({ a: [0, 4], b: [6, 10], c: [10, 14], as: [0, 4], bs: [6, 10] });
		expect(["b", "c", "bs"].map(trackOf)).toEqual(["main", "main", "sound"]);
		editor.command.undo();
		expect(saved()).toMatchObject({ b: [4, 8], c: [8, 12], bs: [4, 8] });
	});

	test("on to another track, clips in a row stay in a row and the sound stays below", () => {
		const controller = dragger(linked());
		controller.onElementMouseDown({ event: press({}), ...find("b") });
		send("mousemove", px(6), OVER);
		const view = controller.view;
		expect(view.kind === "dragging" && [...(view.onOwnTrackIds ?? [])]).toEqual(["bs"]);
		send("mouseup", px(6), OVER);
		expect(["b", "c", "bs"].map(trackOf)).toEqual(["over", "over", "sound"]);
		expect(saved()).toMatchObject({ b: [6, 10], c: [10, 14], bs: [6, 10] });
	});

	test("sound that would land on other sound gets its own track", () => {
		const tracks = linked();
		tracks.audio[0].elements.push(sound("later", 9, 4));
		const controller = dragger(tracks);
		controller.onElementMouseDown({ event: press({}), ...find("b") });
		send("mousemove", px(6), MAIN);
		send("mouseup", px(6), MAIN);
		expect(saved()).toMatchObject({ b: [6, 10], bs: [6, 10], later: [9, 13] });
		const { audio } = editor.scenes.getActiveScene().tracks;
		expect(audio.map(({ elements }) => elements.map(({ id }) => id))).toEqual([["as", "later"], ["bs"]]);
	});

	test("the main track still starts at the beginning", () => {
		const controller = dragger(scene({ main: [video("a", 0, 4, L)], audio: [sound("as", 1, 4, L)] }));
		controller.onElementMouseDown({ event: press({}), ...find("as") });
		send("mousemove", px(5), 100);
		send("mouseup", px(5), 100);
		expect(saved()).toEqual({ a: [0, 4], as: [1, 5] });
	});

	test("a click selects the group, an Alt-click one clip, which then moves alone", () => {
		const controller = dragger(linked());
		const click = (keys: Parameters<typeof press>[0]) => {
			controller.onElementMouseDown({ event: press(keys), ...find("bs") });
			send("mouseup");
			controller.onElementClick({ event: press({ ...keys, detail: 0 }), ...find("bs") });
		};
		click({});
		expect(ids()).toEqual(["b", "bs", "c"]);
		click({ altKey: true });
		expect(ids()).toEqual(["bs"]);
		controller.onElementMouseDown({ event: press({}), ...find("bs") });
		send("mousemove", px(6), 160);
		send("mouseup", px(6), 160);
		expect(saved()).toMatchObject({ b: [4, 8], c: [8, 12], bs: [6, 10] });
	});

	test("Alt slips the sound along, unless the clip was picked alone", () => {
		const tracks = scene({ main: [video("b", 0, 4, { from: 10, ...L })], audio: [{ ...sound("bs", 0, 4, L), trimStart: at(10), trimEnd: at(46) }] });
		const slip = () => {
			const controller = dragger(tracks);
			controller.onElementMouseDown({ event: press({ altKey: true }), ...find("b") });
			send("mousemove", px(1));
			send("mouseup");
			return ["b", "bs"].map((id) => seconds(find(id).element.trimStart));
		};
		expect(slip()).toEqual([9, 9]);
		selected = [{ trackId: "main", elementId: "b" }];
		expect(slip()).toEqual([9, 10]);
	});
});

describe("dragging an edge", () => {
	function resizer(tracks: SceneTracks) {
		editor = openProject({ tracks });
		const config: ResizeConfig = {
			zoomLevel: 1,
			snappingEnabled: false,
			isShiftHeld: () => false,
			getSceneTracks: () => editor.scenes.getActiveScene().tracks,
			getCurrentPlayheadTime: () => at(0),
			getActiveProjectFps: () => FPS,
			selectedElements: selected,
			discardPreview: () => editor.timeline.discardPreview(),
			previewElements: preview,
			commitElements: (updates, { isRoll }) => {
				if (isRoll) applyTrim({ editor, updates });
				else {
					editor.timeline.updateElements({
						updates: updates.map(({ patch, ...ref }) => ({ ...ref, patch: patch as Partial<TimelineElement> })),
					});
				}
			},
		};
		return new ResizeController({ configRef: { current: config } });
	}

	test("with Alt moves the cut", () => {
		const controller = resizer(film());
		controller.onResizeStart({ event: press({ altKey: true }), ...find("b"), side: "left" });
		send("mousemove", px(-1));
		expect(shown()).toEqual({ a: [0, 3], b: [3, 8], c: [8, 12] });
		send("mouseup");
		expect(saved()).toEqual({ a: [0, 3], b: [3, 8], c: [8, 12] });
		editor.command.undo();
		expect(saved()).toEqual({ a: [0, 4], b: [4, 8], c: [8, 12] });
	});

	test("linked clips are trimmed together, one that was picked alone isn't", () => {
		const tracks = scene({ main: [video("a", 0, 4, { linkId: "one" })], audio: [sound("as", 0, 4, { linkId: "one" })] });
		let controller = resizer(tracks);
		controller.onResizeStart({ event: press({}), ...find("a"), side: "right" });
		send("mousemove", px(-1));
		send("mouseup");
		expect(saved()).toEqual({ a: [0, 3], as: [0, 3] });
		selected = [{ trackId: "main", elementId: "a" }];
		controller = resizer(tracks);
		controller.onResizeStart({ event: press({}), ...find("a"), side: "right" });
		send("mousemove", px(1));
		send("mouseup");
		expect(saved()).toEqual({ a: [0, 5], as: [0, 4] });
	});

	test("of clips in a row only the end of the row moves", () => {
		selected = ["a", "b", "c"].map((elementId) => ({ trackId: "main", elementId }));
		const controller = resizer(film());
		controller.onResizeStart({ event: press({}), ...find("c"), side: "right" });
		send("mousemove", px(2));
		send("mouseup");
		expect(saved()).toEqual({ a: [0, 4], b: [4, 8], c: [8, 14] });
	});

	test("without Alt, or at a gap, trims only that clip", () => {
		let controller = resizer(film());
		controller.onResizeStart({ event: press({}), ...find("c"), side: "right" });
		send("mousemove", px(-1));
		send("mouseup");
		expect(saved()).toEqual({ a: [0, 4], b: [4, 8], c: [8, 11] });
		controller = resizer(scene({ main: [video("a", 0, 4), video("b", 6, 4, { from: 10 })] }));
		controller.onResizeStart({ event: press({ altKey: true }), ...find("b"), side: "left" });
		send("mousemove", px(-1));
		send("mouseup");
		expect(saved()).toEqual({ a: [0, 4], b: [5, 10] });
	});
});