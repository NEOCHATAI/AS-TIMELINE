import { beforeEach, describe, expect, test } from "bun:test";
import type { EditorCore } from "@/core";
import { lockTrack } from "@/editing/actions";
import { openProject, picture, scene, title, video } from "@/editing/__tests__/open-project";
import { AddReframedCommand } from "@/reframe/reframe-command";
import type { MediaAsset } from "@/media/types";
import { compositingHandlers } from "../compositing-tools";
import { colorHandlers } from "../color-tools";
import { editorReady } from "../host";
import { describeClipById } from "../project-access";

const asset = (id: string, type: "video" | "image") => ({ id, name: id, type, width: 1920, height: 1080, duration: 60, file: new File([], id) }) as unknown as MediaAsset;
const context = {} as Parameters<(typeof compositingHandlers)[string]>[1];
const run = async (tool: string, args: Record<string, unknown>) => (await (compositingHandlers[tool] ?? colorHandlers[tool])(args, context)) as Record<string, never>;

let editor: EditorCore;
beforeEach(() => {
	editor = openProject({
		tracks: scene({ main: [video("film", 0, 10)], video: [picture("logo", 0, 10)], text: [title("words", 0, 10)] }),
		assets: [asset("film", "video"), asset("photo", "image")],
	});
	editorReady.projectId = "project";
});

describe("clips that work together", () => {
	test("a video goes inside a title and comes out again", async () => {
		await run("put_video_inside_text", { elementIds: ["words", "film"] });
		expect(describeClipById("film").shownInside).toEqual({ mode: "alpha", elementIds: ["words"] });
		await run("set_matte", { elementId: "film", mode: "luma-inverted", stencilId: "logo" });
		expect(describeClipById("film").shownInside).toEqual({ mode: "luma-inverted", elementIds: ["logo"] });
		await run("set_matte", { elementId: "film", mode: "off" });
		expect(describeClipById("film").shownInside).toBeUndefined();
	});

	test("a clip moves with another one until it is let go", async () => {
		await run("set_parent", { elementIds: ["words"], parentId: "logo" });
		expect(describeClipById("words").movesWith).toEqual(["logo"]);
		await run("set_parent", { elementIds: ["words"] });
		expect(describeClipById("words").movesWith).toBeUndefined();
	});

	test("a controller holds several clips", async () => {
		const { controller } = await run("add_controller", { elementIds: ["words", "logo"] });
		const { id, isController } = controller as { id: string; isController: boolean };
		expect(isController).toBe(true);
		expect([describeClipById("words").movesWith, describeClipById("logo").movesWith]).toEqual([[id], [id]]);
	});

	test("motion blur, and how much of it", async () => {
		expect(await run("set_motion_blur", { elementIds: ["film"], shutterAngle: 270 })).toEqual({ clipsChanged: 1, shutterAngle: 270 } as never);
		expect(describeClipById("film").motionBlur).toBe(true);
		await run("set_motion_blur", { elementIds: ["film"], on: false });
		expect(describeClipById("film").motionBlur).toBeUndefined();
		expect(run("set_motion_blur", {})).rejects.toThrow("Pass elementIds");
	});

	test("a clip on a locked track stays as it is", async () => {
		lockTrack({ editor, trackId: "main" });
		expect(run("set_motion_blur", { elementIds: ["film"] })).rejects.toThrow(/locked/);
		expect(run("add_mask", { elementId: "film", type: "ellipse" })).rejects.toThrow(/locked/);
		expect(describeClipById("film").masks).toBeUndefined();
	});

	test("ids that don't exist are named", () => {
		expect(run("set_parent", { elementIds: ["words"], parentId: "nobody" })).rejects.toThrow(/nobody/);
		expect(run("match_color", { elementIds: ["film"] })).rejects.toThrow("either");
	});
});

describe("masks", () => {
	test("are added, changed, combined and taken away", async () => {
		const { maskId } = await run("add_mask", { elementId: "film", type: "ellipse", params: { centerX: 0.1, feather: 20 } });
		const second = await run("add_mask", { elementId: "film", type: "rectangle", mode: "subtract" });
		const [first, other] = describeClipById("film").masks ?? [];
		expect(first).toMatchObject({ id: maskId, type: "ellipse", mode: "add", use: "cut", params: { centerX: 0.1, feather: 20 } });
		expect(other).toMatchObject({ id: second.maskId, mode: "subtract" });

		await run("change_mask", { elementId: "film", maskId, use: "effects", params: { inverted: true } });
		expect(describeClipById("film").masks?.[0]).toMatchObject({ use: "effects", params: { inverted: true, feather: 20 } });
		await run("change_mask", { elementId: "film", maskId, use: "cut" });
		expect(describeClipById("film").masks?.[0].use).toBe("cut");
		await run("change_mask", { elementId: "film", maskId, remove: true });
		expect(describeClipById("film").masks).toHaveLength(1);
	});

	test("say what is wrong", async () => {
		const { maskId } = await run("add_mask", { elementId: "film", type: "ellipse" });
		expect(run("change_mask", { elementId: "film", maskId, params: { feather: { a: 1 } } })).rejects.toThrow("has to be a number");
		expect(run("change_mask", { elementId: "film", maskId, params: { softness: 1 } })).rejects.toThrow('no setting "softness"');
		expect(run("change_mask", { elementId: "film", maskId, use: "effects", effectIds: ["x"] })).rejects.toThrow("effect that is on this clip");
		expect(run("mask_target", { elementId: "film", use: "effects" })).rejects.toThrow("follow");
		expect(run("add_mask", { elementId: "words", type: "ellipse" })).rejects.toThrow("Only videos");
	});
});

test("each timeline comes back with its own canvas", () => {
	const wide = editor.scenes.getActiveScene();
	const canvas = () => editor.project.getActive().settings.canvasSize;
	const tall = { width: 1080, height: 1920 };
	editor.command.execute({ command: new AddReframedCommand({ scene: { ...wide, id: "tall", name: "Main 9:16", isMain: false }, inner: [], canvas: tall }) });
	expect(canvas()).toEqual(tall);
	editor.scenes.show({ sceneId: wide.id });
	expect(canvas()).toEqual({ width: 1920, height: 1080 });
	expect(editor.project.getActive().currentSceneId).toBe(wide.id);
	editor.scenes.show({ sceneId: "tall" });
	expect(canvas()).toEqual(tall);
	editor.command.undo();
	expect(canvas()).toEqual({ width: 1920, height: 1080 });
	expect(editor.scenes.getScenes()).toHaveLength(1);
});
