import { describe, expect, test } from "bun:test";
import type { EditorCore } from "@/core";
import type { MediaAsset } from "@/media/types";
import { getFileTimeAtClipTime } from "@/retime";
import type { AudioElement, ImageElement, VideoElement } from "@/timeline";
import { replaceClip } from "../actions";
import { at, drift, elementsOf, layout, openProject, picture, scene, seconds, sound, title, video } from "./open-project";

const media = (id: string, type: MediaAsset["type"], duration?: number, rest: Partial<MediaAsset> = {}): MediaAsset => ({
	id,
	type,
	name: `${id} file`,
	file: new File([], id),
	url: `blob:${id}`,
	duration,
	...rest,
});
const assets = [
	media("film", "video", 60),
	media("other", "video", 20, { hasAudio: true }),
	media("graded", "video", 60.02),
	media("silent", "video", 20, { hasAudio: false }),
	media("short", "video", 1.51),
	media("photo", "image"),
	media("song", "audio", 100),
	media("broken", "video", 0),
];
const read = (editor: EditorCore, id: string) => {
	const found = elementsOf(editor.scenes.getActiveScene().tracks).find((clip) => clip.id === id);
	if (!found) throw new Error(id);
	return found;
};
const fileAt = (clip: VideoElement, clipTime: number) => seconds(getFileTimeAtClipTime({ footage: clip, clipTime: at(clipTime) }));
const on = (elementId: string, trackId = "main") => ({ trackId, elementId });

describe("replace clip", () => {
	test("keeps place, length, look and speed", () => {
		const clip = video("a", 1, 4, {
			from: 9,
			retime: { rate: 2, maintainPitch: true },
			params: { "transform.scaleX": 2, volume: -3 },
			effects: [{ id: "e", type: "gaussian-blur", params: { amount: 5 }, enabled: true }],
			masks: [],
			transitionIn: { type: "fade", duration: at(0.5) },
			angle: "camera",
			hidden: true,
		});
		const editor = openProject({ assets, tracks: scene({ main: [video("z", 0, 1), clip, video("b", 5, 2)] }) });
		expect(replaceClip({ editor, ...on("a"), mediaId: "other" })).toEqual({ isShorter: false });
		const next = read(editor, "a") as VideoElement;
		expect(next).toMatchObject({
			mediaId: "other",
			name: "other file",
			startTime: at(1),
			duration: at(4),
			trimStart: at(0),
			trimEnd: at(12),
			sourceDuration: at(20),
			retime: { rate: 2, maintainPitch: true },
			params: clip.params,
			effects: clip.effects,
			transitionIn: clip.transitionIn,
			hidden: true,
		});
		expect(next.angle).toBeUndefined();
		editor.command.undo();
		expect(read(editor, "a")).toEqual(clip);
	});

	test("a new version of the same shot shows the same part", () => {
		const editor = openProject({ assets, tracks: scene({ main: [video("a", 0, 4, { from: 9 })] }) });
		replaceClip({ editor, ...on("a"), mediaId: "graded" });
		expect((read(editor, "a") as VideoElement).trimStart).toBe(at(9));
		replaceClip({ editor, ...on("a"), mediaId: "graded", from: at(30) });
		expect((read(editor, "a") as VideoElement).trimStart).toBe(at(30));
	});

	test("starting late in the file moves back until the clip is filled", () => {
		const editor = openProject({ assets, tracks: scene({ main: [video("a", 0, 4)] }) });
		expect(replaceClip({ editor, ...on("a"), mediaId: "other", from: at(18) })).toEqual({ isShorter: false });
		expect(read(editor, "a")).toMatchObject({ trimStart: at(16), trimEnd: at(0), duration: at(4) });
	});

	test("backwards clips end where they are told to start", () => {
		const editor = openProject({ assets, tracks: scene({ main: [video("a", 0, 4, { retime: { rate: 1, reverse: true } })] }) });
		replaceClip({ editor, ...on("a"), mediaId: "other", from: at(3) });
		const clip = read(editor, "a") as VideoElement;
		expect([fileAt(clip, 0), fileAt(clip, 4)]).toEqual([7, 3]);
		expect(drift(clip)).toBe(0);
	});

	test("a file that is too short makes the clip shorter, in whole frames", () => {
		const curve = [{ at: 0, rate: 1 }, { at: at(8), rate: 3 }];
		for (const retime of [undefined, { rate: 0.5 }, { rate: 2, curve }]) {
			const editor = openProject({ assets, tracks: scene({ main: [video("a", 0, 4, { retime }), video("b", 4, 1)] }) });
			expect(replaceClip({ editor, ...on("a"), mediaId: "short" })).toEqual({ isShorter: true });
			const clip = read(editor, "a") as VideoElement;
			const frames = clip.duration / at(1 / 30);
			expect(frames).toBeCloseTo(Math.round(frames), 5);
			expect(clip.trimEnd).toBeGreaterThanOrEqual(0);
			expect(drift(clip)).toBeLessThanOrEqual(1);
			expect(layout(editor.scenes.getActiveScene().tracks).b).toEqual([4, 5]);
			if (!retime) expect(seconds(clip.duration)).toBe(1.5);
		}
	});

	test("photos and videos take each other's place", () => {
		const editor = openProject({ assets, tracks: scene({ main: [video("a", 0, 4, { retime: { rate: 2 } }), picture("p", 4, 3)] }) });
		replaceClip({ editor, ...on("a"), mediaId: "photo" });
		const photo = read(editor, "a") as ImageElement;
		expect(photo).toMatchObject({ type: "image", duration: at(4), trimStart: 0, trimEnd: 0 });
		expect("retime" in photo || "sourceDuration" in photo).toBe(false);
		replaceClip({ editor, ...on("p"), mediaId: "other" });
		expect(read(editor, "p")).toMatchObject({ type: "video", startTime: at(4), duration: at(3), trimEnd: at(17), isSourceAudioEnabled: true });
	});

	test("sound clips take music, or the sound of a video", () => {
		const library = { ...sound("l", 5, 2), sourceType: "library", sourceUrl: "https://x", mediaId: undefined } as unknown as AudioElement;
		const editor = openProject({ assets, tracks: scene({ audio: [sound("s", 0, 4), library] }) });
		replaceClip({ editor, ...on("s", "sound"), mediaId: "song" });
		expect(read(editor, "s")).toMatchObject({ type: "audio", sourceType: "upload", mediaId: "song", trimEnd: at(96) });
		replaceClip({ editor, ...on("l", "sound"), mediaId: "other" });
		expect(read(editor, "l")).toMatchObject({ type: "audio", sourceType: "upload", mediaId: "other" });
		expect("sourceUrl" in read(editor, "l")).toBe(false);
		expect(() => replaceClip({ editor, ...on("s", "sound"), mediaId: "silent" })).toThrow("has sound");
	});

	test("says why it can't", () => {
		const editor = openProject({ assets, tracks: scene({ main: [video("a", 0, 4)], text: [title("t", 0, 2)] }) });
		expect(() => replaceClip({ editor, ...on("a"), mediaId: "song" })).toThrow("Pick a video or a photo");
		expect(() => replaceClip({ editor, ...on("a"), mediaId: "gone" })).toThrow("isn't in this project");
		expect(() => replaceClip({ editor, ...on("a"), mediaId: "broken" })).toThrow("no length");
		expect(() => replaceClip({ editor, ...on("t", "titles"), mediaId: "photo" })).toThrow("Only video, photo and sound");
		expect(() => replaceClip({ editor, ...on("gone"), mediaId: "photo" })).toThrow("isn't on the timeline");
		expect(editor.command.canUndo()).toBe(false);
	});
});