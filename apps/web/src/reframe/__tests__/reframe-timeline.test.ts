import { describe, expect, test } from "bun:test";
import { at, openProject, scene, sound, video } from "@/editing/__tests__/open-project";
import type { MediaAsset } from "@/media/types";
import { makeCompound } from "@/nested/actions";
import { allElements, sceneInClip } from "@/nested/media";
import { fromProjectRecord, toProjectRecord } from "@/services/storage/project-record";
import type { SceneTracks } from "@/timeline";
import { reframeTimeline } from "../actions";
import { copyTimeline } from "../copy-timeline";
import { canvasOf, switchCanvas } from "../scene-canvas";

const WIDE = { width: 1920, height: 1080 };
const film = { id: "film", name: "film", type: "video", file: new File([], "film.mp4"), ...WIDE } as MediaAsset;
const idsOf = (tracks: SceneTracks) => [...tracks.overlay, tracks.main, ...tracks.audio].flatMap(({ id, elements }) => [id, ...elements.map((element) => element.id)]);

const open = () => openProject({ assets: [film], tracks: scene({ main: [video("a", 0, 4, { linkId: "pair" }), video("b", 4, 4)], video: [video("over", 1, 2)], audio: [sound("s", 0, 4, { linkId: "pair" })] }) });

describe("reframing a timeline", () => {
	test("adds a copy with its own canvas and shows it; undo takes it all back in one step", async () => {
		const editor = open();
		const before = editor.scenes.getActiveScene();
		// The file can't be read here, so every clip shows its middle.
		const result = await reframeTimeline({ editor, shape: "9:16" });
		expect(result).toMatchObject({ name: "Main 9:16", canvas: { width: 1080, height: 1920 }, pictures: 3, unread: ["over", "a", "b"] });

		const copy = editor.scenes.getActiveScene();
		expect(copy.id).toBe(result.sceneId);
		expect(copy.isMain).toBe(false);
		expect(editor.project.getActive()).toMatchObject({ currentSceneId: copy.id, settings: { canvasSize: { width: 1080, height: 1920 } } });
		const original = editor.scenes.getScenes().find(({ id }) => id === before.id);
		expect(original?.tracks).toBe(before.tracks);
		expect(canvasOf(original)).toEqual(WIDE);

		// Nothing shared, and clips that belong together still do.
		const old = new Set(idsOf(before.tracks));
		expect(idsOf(copy.tracks).some((id) => old.has(id))).toBe(false);
		const [picture, , , heard] = [...copy.tracks.main.elements, ...copy.tracks.overlay[0].elements, ...copy.tracks.audio[0].elements];
		expect(picture.linkId).toBe(heard.linkId as string);
		expect(picture.linkId).not.toBe("pair");
		expect(copy.tracks.main.elements.map(({ startTime }) => startTime)).toEqual([at(0), at(4)]);

		editor.command.undo();
		expect(editor.scenes.getScenes()).toHaveLength(1);
		expect(editor.scenes.getActiveScene().tracks).toBe(before.tracks);
		expect(editor.project.getActive()).toMatchObject({ currentSceneId: before.id, settings: { canvasSize: WIDE } });
		expect(editor.command.canUndo()).toBe(false);

		editor.command.redo();
		expect(editor.scenes.getActiveScene().id).toBe(copy.id);
		expect(editor.project.getActive().settings.canvasSize).toEqual({ width: 1080, height: 1920 });
	});

	test("edits in the copy leave the original alone", async () => {
		const editor = open();
		const before = editor.scenes.getActiveScene().tracks;
		await reframeTimeline({ editor, shape: "1:1" });
		const { main } = editor.scenes.getActiveScene().tracks;
		editor.timeline.updateElements({ updates: [{ trackId: main.id, elementId: main.elements[0].id, patch: { params: { opacity: 0.5 } } }] });
		expect(editor.scenes.getScenes().find(({ isMain }) => isMain)?.tracks).toBe(before);
	});

	test("compound clips get a reframed timeline of their own", async () => {
		const editor = open();
		makeCompound({ editor, clips: [{ trackId: "main", elementId: "b" }], name: "Inside" });
		const inner = editor.scenes.getScenes().find(({ kind }) => kind === "compound");
		await reframeTimeline({ editor, shape: "9:16" });
		const clip = allElements(editor.scenes.getActiveScene().tracks).find((element) => sceneInClip(element));
		const copied = editor.scenes.getScenes().find(({ id }) => clip && id === sceneInClip(clip));
		expect(copied?.id).not.toBe(inner?.id);
		expect(copied?.name).toBe("Inside 9:16");
		expect(canvasOf(copied)).toEqual({ width: 1080, height: 1920 });
		expect(copied?.tracks.main.elements[0].params["transform.scaleX"]).toBeCloseTo((1920 / 1080) ** 2, 3);
		// The clip around it has the shape of the canvas already.
		expect(clip?.params["transform.scaleX"] ?? 1).toBe(1);
	});

	test("says why when there is nothing to do", async () => {
		await expect(reframeTimeline({ editor: openProject(), shape: "9:16" })).rejects.toThrow("nothing on this timeline");
		const editor = open();
		await reframeTimeline({ editor, shape: "9:16" });
		await expect(reframeTimeline({ editor, shape: "9:16" })).rejects.toThrow("9:16 already");
	});

	test("being stopped changes nothing", async () => {
		const editor = open();
		const stop = new AbortController();
		stop.abort();
		await expect(reframeTimeline({ editor, shape: "9:16", signal: stop.signal })).rejects.toThrow();
		expect(editor.scenes.getScenes()).toHaveLength(1);
		expect(editor.command.canUndo()).toBe(false);
	});

	test("the canvas of each timeline is saved with the project", async () => {
		const editor = open();
		await reframeTimeline({ editor, shape: "4:5" });
		const project = fromProjectRecord({ record: JSON.parse(JSON.stringify(toProjectRecord({ project: editor.project.getActive() }))) });
		expect(project.scenes.map(canvasOf)).toEqual([WIDE, { width: 1080, height: 1350 }]);
	});
});

describe("the canvas follows the timeline on screen", () => {
	const main = { ...openProject().scenes.getActiveScene(), id: "main" };
	const tall = { width: 1080, height: 1920 };

	test("projects without a reframed copy stay as they are", () => {
		expect(switchCanvas({ scenes: [main, { ...main, id: "b" }], leaving: "main", coming: "b", canvas: WIDE })).toBeNull();
	});

	test("there and back, also after the canvas was changed by hand", () => {
		const scenes = [{ ...main, canvasSize: WIDE }, { ...main, id: "copy", canvasSize: tall }, { ...main, id: "later" }];
		const square = { width: 1080, height: 1080 };
		const back = switchCanvas({ scenes, leaving: "copy", coming: "main", canvas: square });
		expect(back?.canvas).toEqual(WIDE);
		expect(switchCanvas({ scenes: back?.scenes ?? [], leaving: "main", coming: "copy", canvas: WIDE })?.canvas).toEqual(square);
		// One made since has none, so it takes the one that is there.
		expect(switchCanvas({ scenes, leaving: "main", coming: "later", canvas: WIDE })?.canvas).toEqual(WIDE);
		expect(switchCanvas({ scenes, leaving: "main", coming: "main", canvas: WIDE })).toBeNull();
	});
});

test("a multicam clip in a copy still shows the same camera", () => {
	const inner = { ...openProject({ tracks: scene({ main: [video("x", 0, 4)], video: [video("y", 0, 4)] }) }).scenes.getActiveScene(), id: "cams", kind: "multicam" as const, isMain: false };
	const outer = { ...inner, id: "outer", kind: undefined, tracks: scene({ main: [video("m", 0, 4, { mediaId: "scene:cams", angle: "over" })] }) };
	const copied = copyTimeline({ scenes: [outer, inner], sceneId: "outer", nameOf: ({ name }) => name, change: ({ tracks }) => tracks });
	const [clip] = copied.scene.tracks.main.elements;
	expect(copied.inner).toHaveLength(1);
	expect(clip.type === "video" && clip.angle).toBe(copied.inner[0].tracks.overlay[0].id);
});
