import { describe, expect, test } from "bun:test";
import type { MediaAsset } from "@/media/types";
import type { AudioElement, SceneTracks, TextElement, TScene, VideoElement } from "@/timeline";
import { buildDefaultScene } from "@/timeline/scenes";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";
import { cutToRange } from "../cut";
import { flatten } from "../flatten";
import { allElements, createMediaList, hasInside, mediaIdOfScene, sceneInClip } from "../media";
import { breakApart, buildMulticam, buildSceneOf, camerasOf, fitClipsOf, freeName, nestClips, replaceWithClip, usersOf } from "../nest";

const s = (seconds: number) => mediaTime({ ticks: Math.round(seconds * TICKS_PER_SECOND) });
const seconds = (ticks: number) => ticks / TICKS_PER_SECOND;

const video = (id: string, start: number, duration: number, more: Partial<VideoElement> = {}): VideoElement => ({
	id, type: "video", name: id, mediaId: `file-${id}`, startTime: s(start), duration: s(duration), trimStart: s(1), trimEnd: s(2), params: {}, ...more,
});
const text = (id: string, start: number, duration: number): TextElement => ({
	id, type: "text", name: id, startTime: s(start), duration: s(duration), trimStart: s(0), trimEnd: s(0), params: { content: id },
});
const sound = (id: string, start: number, duration: number): AudioElement => ({
	id, type: "audio", sourceType: "upload", name: id, mediaId: `file-${id}`, startTime: s(start), duration: s(duration), trimStart: s(0), trimEnd: s(0), params: {},
});
const base = { name: "", muted: false, hidden: false };
const timeline = ({ main = [], titles = [], over = [], sounds = [] }: { main?: VideoElement[]; titles?: TextElement[]; over?: VideoElement[]; sounds?: AudioElement[] }): SceneTracks => ({
	overlay: [
		...(titles.length ? [{ ...base, id: "titles", type: "text" as const, elements: titles }] : []),
		...(over.length ? [{ ...base, id: "over", type: "video" as const, elements: over }] : []),
	],
	main: { ...base, id: "main", type: "video", elements: main },
	audio: sounds.length ? [{ ...base, id: "sounds", type: "audio", elements: sounds }] : [],
});
const places = (tracks: SceneTracks) => allElements(tracks).map(({ name, startTime, duration }) => [name, seconds(startTime), seconds(duration)]);
const must = <T>(value: T | null | undefined): T => {
	if (value === null || value === undefined) throw new Error("missing");
	return value;
};

describe("cutting a clip to a range", () => {
	test("keeps the same footage under the same moments", () => {
		const cut = must(cutToRange({ element: video("a", 10, 8), from: s(12), to: s(15) }));
		expect([cut.startTime, cut.duration, cut.trimStart, cut.trimEnd].map(seconds)).toEqual([12, 3, 3, 5]);
	});

	test("counts sped-up footage at its own pace", () => {
		const cut = must(cutToRange({ element: video("a", 0, 4, { retime: { rate: 2 } }), from: s(1), to: s(3) }));
		expect([cut.trimStart, cut.trimEnd].map(seconds)).toEqual([3, 4]);
	});

	test("is nothing outside the clip, and the clip itself around it", () => {
		const clip = video("a", 2, 2);
		expect(cutToRange({ element: clip, from: s(4), to: s(6) })).toBeNull();
		expect(cutToRange({ element: clip, from: s(0), to: s(9) })).toBe(clip);
	});
});

describe("compound clips", () => {
	const tracks = timeline({ main: [video("a", 0, 4), video("b", 4, 6), video("c", 10, 5)], titles: [text("t", 5, 2)], sounds: [sound("m", 4, 6)] });

	test("moves the clips into a timeline that starts at zero", () => {
		const nested = must(nestClips({ tracks, elementIds: new Set(["b", "t", "m"]), name: "Compound 1" }));
		expect(places(nested.scene.tracks)).toEqual([["t", 1, 2], ["b", 0, 6], ["m", 0, 6]]);
		expect(places(nested.tracks).filter(([name]) => name !== "t" && name !== "m")).toEqual([["a", 0, 4], ["Compound 1", 4, 6], ["c", 10, 5]]);
		const clip = must(allElements(nested.tracks).find(({ id }) => id === nested.clip.elementId));
		expect(sceneInClip(clip)).toBe(nested.scene.id);
		expect(nested.clip.trackId).toBe("main");
	});

	test("needs a picture", () => {
		expect(nestClips({ tracks, elementIds: new Set(["m"]), name: "x" })).toBeNull();
	});

	test("goes above clips it would run into", () => {
		const nested = must(nestClips({ tracks: timeline({ main: [video("a", 0, 4), video("b", 4, 2)], titles: [text("t", 1, 9)] }), elementIds: new Set(["a", "t"]), name: "x" }));
		expect(places({ ...nested.tracks, overlay: [] })).toEqual([["b", 4, 2]]);
		expect(nested.tracks.overlay.at(-1)?.elements.map(({ id }) => id)).toEqual([nested.clip.elementId]);
	});

	test("comes apart into what went in", () => {
		const nested = must(nestClips({ tracks, elementIds: new Set(["b", "t", "m"]), name: "x" }));
		const apart = breakApart({ tracks: nested.tracks, clip: nested.clip, inside: nested.scene.tracks, isMulticam: false });
		expect(places(apart.tracks).toSorted()).toEqual(places(tracks).toSorted());
		expect(apart.clips).toHaveLength(3);
	});

	test("gives back only the part that was left of it", () => {
		const nested = must(nestClips({ tracks, elementIds: new Set(["b", "t"]), name: "x" }));
		const clip = must(cutToRange({ element: must(allElements(nested.tracks).find(({ id }) => id === nested.clip.elementId)), from: s(6), to: s(9) }));
		const trimmed = { ...nested.tracks, main: { ...nested.tracks.main, elements: nested.tracks.main.elements.map((element) => (element.id === clip.id ? (clip as VideoElement) : element)) } };
		const apart = breakApart({ tracks: trimmed, clip: nested.clip, inside: nested.scene.tracks, isMulticam: false });
		const b = must(allElements(apart.tracks).find(({ name }) => name === "b"));
		expect([b.startTime, b.duration, b.trimStart].map(seconds)).toEqual([6, 3, 3]);
		expect(places(apart.tracks).find(([name]) => name === "t")).toEqual(["t", 6, 1]);
	});

	test("refuses to come apart at another speed", () => {
		const nested = must(nestClips({ tracks, elementIds: new Set(["b"]), name: "x" }));
		const fast = { ...nested.tracks, main: { ...nested.tracks.main, elements: nested.tracks.main.elements.map((element) => ({ ...element, retime: { rate: 2 } }) as VideoElement) } };
		expect(() => breakApart({ tracks: fast, clip: nested.clip, inside: nested.scene.tracks, isMulticam: false })).toThrow(/speed/);
	});

	test("keep their place when the timeline inside gets longer", () => {
		const nested = must(nestClips({ tracks, elementIds: new Set(["b"]), name: "x" }));
		const main: TScene = { ...buildDefaultScene({ name: "Main", isMain: true }), tracks: nested.tracks };
		const longer: TScene = { ...nested.scene, tracks: timeline({ main: [video("b", 0, 9)] }) };
		const [fitted] = fitClipsOf({ scenes: [main, longer], sceneId: longer.id });
		const clip = must(allElements(fitted.tracks).find((element) => sceneInClip(element) === longer.id));
		expect([clip.duration, clip.trimEnd].map(seconds)).toEqual([6, 3]);
		const scenes = [main, nested.scene];
		expect(fitClipsOf({ scenes, sceneId: nested.scene.id })).toBe(scenes);
	});
});

describe("timelines as media", () => {
	const inner = buildSceneOf({ name: "Compound 1", kind: "compound", tracks: timeline({ main: [video("a", 0, 3)] }) });
	const placed = replaceWithClip({ tracks: timeline({}), replaced: new Set(), scene: inner, startTime: s(0) });
	const outer: TScene = { ...buildDefaultScene({ name: "Main", isMain: true }), tracks: placed.tracks };
	const file: MediaAsset = { id: "file-a", name: "a", type: "video", file: new File([], "a"), hasAudio: false };
	const canvas = { width: 1920, height: 1080 };

	test("are listed after the files, as one object until they change", () => {
		const list = createMediaList();
		const files = [file];
		const all = list({ files, scenes: [outer, inner], canvas });
		expect(all.map(({ id }) => id)).toEqual(["file-a", mediaIdOfScene(inner.id)]);
		expect([all[1].duration, all[1].hasAudio, all[1].width]).toEqual([3, false, 1920]);
		expect(list({ files, scenes: [{ ...outer }, inner], canvas })).toBe(all);
		expect(list({ files, scenes: [outer, { ...inner, name: "Intro" }], canvas })).not.toBe(all);
	});

	test("know what they are used in, and never hold themselves", () => {
		expect(usersOf({ scenes: [outer, inner], sceneId: inner.id })).toEqual([outer]);
		expect(hasInside({ scenes: [outer, inner], sceneId: outer.id, searched: inner.id })).toBe(true);
		expect(hasInside({ scenes: [outer, inner], sceneId: inner.id, searched: outer.id })).toBe(false);
	});

	test("an empty timeline gets the clip on its main track", () => {
		expect(placed.clip.trackId).toBe("main");
		expect(freeName({ scenes: [outer, inner], base: "Compound" })).toBe("Compound 2");
	});

	test("turn into plain clips for other editors, however deep", () => {
		const middle = replaceWithClip({ tracks: timeline({}), replaced: new Set(), scene: inner, startTime: s(2) });
		const second = buildSceneOf({ name: "Compound 2", kind: "compound", tracks: middle.tracks });
		const top = replaceWithClip({ tracks: timeline({}), replaced: new Set(), scene: second, startTime: s(1) });
		const assets = createMediaList()({ files: [file], scenes: [inner, second], canvas });
		const flat = flatten({ tracks: top.tracks, assets });
		expect(places(flat.tracks)).toEqual([["a", 3, 3]]);
		expect(flat.warnings).toEqual([]);
	});
});

describe("multicam clips", () => {
	const cameras = [video("one", 0, 20), video("two", 20, 15), video("three", 35, 18)];
	const tracks = timeline({ main: cameras });
	const nested = buildMulticam({ tracks, clips: cameras, starts: [s(0), s(3), s(-2)], name: "Multicam 1" });

	test("lay the cameras over each other, lined up", () => {
		const inside = camerasOf(nested.scene.tracks);
		expect(inside.map(({ name, muted, elements }) => [name, muted, elements[0].name, seconds(elements[0].startTime)])).toEqual([
			["Camera 1", false, "one", 2],
			["Camera 2", true, "two", 5],
			["Camera 3", true, "three", 0],
		]);
		expect(places(nested.tracks)).toEqual([["Multicam 1", 0, 22]]);
		expect(nested.tracks.main.elements[0]).toMatchObject({ angle: inside[0].id });
	});

	test("listen to the recorder when there is one", () => {
		const withRecorder = buildMulticam({ tracks: timeline({ main: cameras, sounds: [sound("mic", 0, 30)] }), clips: [...cameras, sound("mic", 0, 30)], starts: [s(0), s(3), s(1), s(0)], name: "x" });
		expect(camerasOf(withRecorder.scene.tracks).every(({ muted }) => muted)).toBe(true);
		expect(withRecorder.scene.tracks.audio[0].elements[0].name).toBe("mic");
	});

	test("come apart into the camera that was seen and the sound that was heard", () => {
		const [, second] = camerasOf(nested.scene.tracks);
		const shown = { ...nested.tracks, main: { ...nested.tracks.main, elements: nested.tracks.main.elements.map((element) => ({ ...element, angle: second.id }) as VideoElement) } };
		const apart = breakApart({ tracks: shown, clip: nested.clip, inside: nested.scene.tracks, isMulticam: true });
		expect(places(apart.tracks)).toEqual([["two", 5, 15], ["one", 2, 20]]);
		expect(apart.tracks.audio).toHaveLength(1);
	});
});
