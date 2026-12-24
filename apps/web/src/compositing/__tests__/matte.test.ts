import { describe, expect, test } from "bun:test";
import type { GraphicElement, SceneTracks, TextElement, TimelineElement, VideoElement } from "@/timeline";
import { updateElementInSceneTracks } from "@/timeline";
import { applyElementUpdate } from "@/timeline/update-pipeline";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";
import { cutToRange } from "@/nested/cut";
import { linkedClips, linkTo } from "../clip-link";
import { type ClipUpdate, placedClips } from "../clips";
import { CONTROLLER_ID } from "../controller";
import { linkMattes } from "../matte";
import { planMatte, planVideoInsideText, shownInside, sortForStencil } from "../plan-matte";
import { type CompositingFields, compositingOf } from "../types";

const s = (seconds: number) => mediaTime({ ticks: Math.round(seconds * TICKS_PER_SECOND) });
type More<T> = Partial<T> & CompositingFields;
const base = (id: string, start: number, duration: number) => ({ id, name: id, startTime: s(start), duration: s(duration), trimStart: s(0), trimEnd: s(0), params: {} });
const video = (id: string, start: number, duration: number, more: More<VideoElement> = {}): VideoElement => ({ ...base(id, start, duration), type: "video", mediaId: `file-${id}`, ...more });
const text = (id: string, start: number, duration: number, more: More<TextElement> = {}): TextElement => ({ ...base(id, start, duration), type: "text", params: { content: id }, ...more });
const shape = (id: string, start: number, duration: number, more: More<GraphicElement> = {}): GraphicElement => ({ ...base(id, start, duration), type: "graphic", definitionId: "rectangle", ...more });
const plain = { name: "", muted: false, hidden: false };

/** Overlay tracks from the top one down. */
const timeline = ({ over = [], main }: { over?: TimelineElement[][]; main: VideoElement[] }): SceneTracks => ({
	overlay: over.map((elements, index) => {
		const type = elements[0]?.type === "text" ? "text" : elements[0]?.type === "graphic" ? "graphic" : elements[0]?.type === "effect" ? "effect" : "video";
		return { ...plain, id: `over-${index}`, type, elements } as SceneTracks["overlay"][number];
	}),
	main: { ...plain, id: "main", type: "video", elements: main },
	audio: [],
});
const links = (tracks: SceneTracks) => linkMattes({ tracks: [...tracks.overlay, tracks.main] });
const apply = (tracks: SceneTracks, updates: ClipUpdate[]) =>
	updates.reduce(
		(now, { trackId, elementId, patch }) =>
			updateElementInSceneTracks({ tracks: now, trackId, elementId, update: (element) => applyElementUpdate({ element, patch, context: { tracks: now, trackId } }) }),
		tracks,
	);
const refs = (tracks: SceneTracks, ...ids: string[]) =>
	placedClips(tracks).filter(({ element }) => ids.includes(element.id)).map(({ trackId, element }) => ({ trackId, elementId: element.id }));

describe("the clip above as a stencil", () => {
	const inside = { matte: { mode: "alpha" as const } };

	test("nothing is linked on a timeline without any", () => {
		const { stencils, stencilsOf } = links(timeline({ over: [[text("t", 0, 5)]], main: [video("v", 0, 5)] }));
		expect([stencils.size, stencilsOf.size]).toEqual([0, 0]);
	});

	test("takes every clip above that overlaps, and only those", () => {
		const { stencilsOf, stencils } = links(
			timeline({ over: [[text("before", 0, 2), text("a", 2, 2), text("b", 4, 3), text("after", 8, 2)]], main: [video("intro", 0, 2), video("v", 2, 6, inside)] }),
		);
		expect(stencilsOf.get("v")).toEqual(["a", "b"]);
		expect([...stencils]).toEqual(["a", "b"]);
	});

	test("a clip that only touches the video is not its stencil", () => {
		expect(links(timeline({ over: [[text("t", 5, 2)]], main: [video("v", 0, 5, inside)] })).stencils.size).toBe(0);
	});

	test("looks past empty places and effect layers, up to the first clip there", () => {
		const effect = { ...base("grade", 0, 9), type: "effect", effectType: "blur" } as TimelineElement;
		const tracks = timeline({ over: [[text("top", 0, 9)], [text("t", 0, 9)], [effect], [shape("later", 6, 2)]], main: [video("v", 0, 5, inside)] });
		expect(links(tracks).stencilsOf.get("v")).toEqual(["t"]);
	});

	test("a hidden stencil works, a hidden clip needs none", () => {
		const hiddenTitle = timeline({ over: [[text("t", 0, 5, { hidden: true })]], main: [video("v", 0, 5, inside)] });
		expect(links(hiddenTitle).stencilsOf.get("v")).toEqual(["t"]);
		const hiddenVideo = timeline({ over: [[text("t", 0, 5)]], main: [video("v", 0, 5, { ...inside, hidden: true })] });
		expect(links(hiddenVideo).stencils.size).toBe(0);
		const onHiddenTrack = timeline({ over: [[text("t", 0, 5)]], main: [video("v", 0, 5, inside)] });
		expect(links({ ...onHiddenTrack, main: { ...onHiddenTrack.main, hidden: true } }).stencils.size).toBe(0);
	});

	test("chains: a clip shown in another can be a stencil itself", () => {
		const { stencilsOf } = links(timeline({ over: [[text("t", 0, 5)], [video("mid", 0, 5, inside)]], main: [video("v", 0, 5, inside)] }));
		expect([stencilsOf.get("v"), stencilsOf.get("mid")]).toEqual([["mid"], ["t"]]);
	});
});

describe("a chosen clip as a stencil", () => {
	test("is found again in both halves after a cut", () => {
		const title = text("t", 0, 6, { family: "t" });
		const left = cutToRange({ element: title, from: s(0), to: s(2) }) as TextElement;
		const right = { ...(cutToRange({ element: title, from: s(2), to: s(6) }) as TextElement), id: "t2" };
		const tracks = timeline({ over: [[left, right], [shape("between", 0, 6)]], main: [video("v", 0, 6, { matte: { mode: "alpha", from: linkTo(title) } })] });
		expect(links(tracks).stencilsOf.get("v")).toEqual(["t", "t2"]);
	});

	test("the original counts before a copy lying over it", () => {
		const title = text("t", 0, 4, { family: "t" });
		const clips = [
			{ trackId: "copies", element: { ...title, id: "copy" } },
			{ trackId: "copies", element: { ...title, id: "later", startTime: s(10) } },
			{ trackId: "titles", element: title },
		];
		expect(linkedClips({ link: linkTo(title), clips }).map(({ element }) => element.id)).toEqual(["t", "later"]);
	});

	test("two clips saved as each other's stencil don't hide each other", () => {
		const to = (id: string) => ({ matte: { mode: "alpha" as const, from: { id, family: id } } });
		const { stencilsOf } = links(timeline({ over: [[video("a", 0, 4, to("b"))]], main: [video("b", 0, 4, to("a"))] }));
		expect([...stencilsOf.keys()]).toEqual(["a"]);
	});
});

describe("choosing a stencil", () => {
	const tracks = timeline({ over: [[text("t", 1, 4)], [shape("box", 0, 3)]], main: [video("v", 0, 6), video("w", 6, 4)] });

	test("the one above", () => {
		const after = apply(tracks, planMatte({ tracks, clipId: "v", choice: { mode: "luma" } }));
		expect(links(after).stencilsOf.get("v")).toEqual(["box"]);
		expect(shownInside({ tracks: after, clipId: "box" }).map(({ element }) => element.id)).toEqual(["v"]);
		const back = apply(after, planMatte({ tracks: after, clipId: "v", choice: null }));
		expect(links(back).stencils.size).toBe(0);
	});

	test("a certain one, which then has a name", () => {
		const after = apply(tracks, planMatte({ tracks, clipId: "v", choice: { mode: "alpha", stencilId: "t" } }));
		expect(links(after).stencilsOf.get("v")).toEqual(["t"]);
		expect(compositingOf(after.overlay[0].elements[0]).family).toBe("t");
	});

	test("says what to do when it can't work", () => {
		const plan = (clipId: string, stencilId?: string) => () => planMatte({ tracks, clipId, choice: { mode: "alpha", stencilId } });
		expect(plan("w")).toThrow("Put a title");
		expect(plan("w", "t")).toThrow("overlap");
		expect(plan("v", "v")).toThrow("inside itself");
		expect(plan("nothing")).toThrow("Pick a clip");
		const nested = apply(tracks, planMatte({ tracks, clipId: "v", choice: { mode: "alpha", stencilId: "t" } }));
		expect(() => planMatte({ tracks: nested, clipId: "t", choice: { mode: "alpha", stencilId: "v" } })).toThrow("itself shown inside");
	});
});

describe("video inside text", () => {
	const tracks = timeline({ over: [[text("t", 1, 4)], [shape("box", 0, 3)]], main: [video("v", 0, 3), video("w", 3, 4), video("x", 7, 2)] });

	test("puts every picked video that overlaps the title inside it, whatever lies between", () => {
		const after = apply(tracks, planVideoInsideText({ tracks, clips: refs(tracks, "t", "v", "w", "x") }));
		const { stencilsOf } = links(after);
		expect([stencilsOf.get("v"), stencilsOf.get("w"), stencilsOf.get("x")]).toEqual([["t"], ["t"], undefined]);
	});

	test("a shape works too, when there is no title among the clips", () => {
		expect(sortForStencil({ tracks, clips: refs(tracks, "box", "v") })?.stencil.element.id).toBe("box");
		expect(sortForStencil({ tracks, clips: refs(tracks, "t", "box", "v") })?.stencil.element.id).toBe("t");
		expect(sortForStencil({ tracks, clips: refs(tracks, "t", "box") })).toBeNull();
	});

	test("a controller is never seen, so nothing goes inside it", () => {
		const steered = timeline({ over: [[shape("steer", 0, 5, { definitionId: CONTROLLER_ID })], [shape("box", 0, 5)]], main: [video("v", 0, 5)] });
		expect(sortForStencil({ tracks: steered, clips: refs(steered, "steer", "v") })).toBeNull();
		expect(sortForStencil({ tracks: steered, clips: refs(steered, "steer", "box", "v") })?.stencil.element.id).toBe("box");
	});

	test("asks for a title and a video, at the same time", () => {
		expect(() => planVideoInsideText({ tracks, clips: refs(tracks, "v", "w") })).toThrow("Pick one title");
		expect(() => planVideoInsideText({ tracks, clips: refs(tracks, "t", "x") })).toThrow("Move the title over");
	});
});
