import { describe, expect, test } from "bun:test";
import type { MediaAsset } from "@/media/types";
import { at, emptyTracks, openProject, seconds } from "@/range/__tests__/open-project";
import type { AudioTrack, SceneTracks, TextElement, TimelineElement, VideoElement } from "@/timeline";
import { closeSourceViewer, dropSource, openInSourceViewer, placeSource } from "../actions";
import { frameAt, lastFrameOf, secondsOfFrame, timeOfFrame } from "../frames";
import { useSourceViewer } from "../store";

const file = new File([], "file");
const film: MediaAsset = { id: "film", name: "Film", type: "video", file, duration: 10, width: 1280, height: 720, fps: 25 };
const song: MediaAsset = { id: "song", name: "Song", type: "audio", file, duration: 60 };
const photo: MediaAsset = { id: "photo", name: "Photo", type: "image", file, width: 400, height: 300 };
const assets = [film, song, photo];

const video = (id: string, start: number, duration: number, extra: Partial<VideoElement> = {}): VideoElement => ({
	id, type: "video", mediaId: "film", name: id, startTime: at(start), duration: at(duration), trimStart: at(0), trimEnd: at(0), params: {}, ...extra,
});
const text = (id: string, start: number, duration: number): TextElement => ({
	id, type: "text", name: id, startTime: at(start), duration: at(duration), trimStart: at(0), trimEnd: at(0), params: {},
});
const audioTrack = (id: string, clips: Array<[string, number, number]>): AudioTrack => ({
	id, name: id, type: "audio", muted: false,
	elements: clips.map(([name, start, duration]) => ({
		id: name, type: "audio", sourceType: "upload", mediaId: "song", name, startTime: at(start), duration: at(duration), trimStart: at(0), trimEnd: at(0), params: {},
	})),
});
const main = (...elements: VideoElement[]): SceneTracks => ({ ...emptyTracks, main: { ...emptyTracks.main, elements } });
const layout = (elements: readonly TimelineElement[]) =>
	[...elements].sort((a, b) => a.startTime - b.startTime).map(({ name, startTime, duration }) => [name, seconds(startTime), seconds(startTime + duration)]);

describe("frames of a file", () => {
	test("a frame is found again from the place a player is sent to", () => {
		for (const fps of [23.976, 25, 29.97, 60]) {
			for (const frame of [0, 1, 7, 1234]) expect(frameAt({ seconds: secondsOfFrame({ frame, fps }), fps })).toBe(frame);
		}
		expect(frameAt({ seconds: 0.99999, fps: 25 })).toBe(25);
		expect(lastFrameOf({ seconds: 10, fps: 25 })).toBe(249);
		expect(lastFrameOf({ seconds: 0, fps: 25 })).toBe(0);
		expect(seconds(timeOfFrame({ frame: 50, fps: 25 }))).toBe(2);
	});
});

describe("insert", () => {
	test("splits what plays at the playhead and pushes the rest on every track", () => {
		const editor = openProject({
			assets,
			tracks: { ...main(video("a", 0, 4), video("b", 4, 4)), overlay: [{ id: "titles", name: "Text", type: "text", hidden: false, elements: [text("title", 5, 2)] }], audio: [audioTrack("music", [["m", 0, 8]])] },
			bookmarks: [{ time: at(1) }, { time: at(6) }],
		});
		const before = editor.scenes.getActiveScene();
		editor.playback.seek({ time: at(2) });
		const ref = placeSource({ editor, assetId: "film", from: at(3), to: at(5), mode: "insert" });

		const { tracks, bookmarks } = editor.scenes.getActiveScene();
		expect(layout(tracks.main.elements)).toEqual([["a", 0, 2], ["Film", 2, 4], ["a", 4, 6], ["b", 6, 10]]);
		expect(layout(tracks.overlay[0].elements)).toEqual([["title", 7, 9]]);
		expect(layout(tracks.audio[0].elements)).toEqual([["m", 0, 2], ["m", 4, 10]]);
		expect(bookmarks.map(({ time }) => seconds(time))).toEqual([1, 8]);
		const placed = tracks.main.elements.find(({ id }) => id === ref.elementId);
		expect([placed?.trimStart, placed?.trimEnd].map((time) => seconds(time ?? -1))).toEqual([3, 5]);
		expect(new Set(tracks.main.elements.map(({ id }) => id)).size).toBe(4);
		expect(editor.selection.getSelectedElements()).toEqual([ref]);
		expect(seconds(editor.playback.getCurrentTime())).toBe(4);

		editor.command.undo();
		expect(editor.scenes.getActiveScene().tracks).toEqual(before.tracks);
		expect(editor.scenes.getActiveScene().bookmarks).toEqual(before.bookmarks);
	});

	test("between two clips nothing is split, and their transition goes", () => {
		const transitionIn = { type: "fade", duration: at(1) } as unknown as VideoElement["transitionIn"];
		const editor = openProject({ assets, tracks: main(video("a", 0, 4), video("b", 4, 4, { transitionIn })) });
		placeSource({ editor, assetId: "film", from: at(0), to: at(1), mode: "insert", time: at(4) });
		const { elements } = editor.scenes.getActiveScene().tracks.main;
		expect(layout(elements)).toEqual([["a", 0, 4], ["Film", 4, 5], ["b", 5, 9]]);
		expect(elements.find(({ id }) => id === "b")?.transitionIn).toBeUndefined();
	});

	test("on the last frame it goes after the end, and again after that", () => {
		const editor = openProject({ assets, tracks: main(video("a", 0, 4)) });
		editor.playback.seek({ time: editor.timeline.getTotalDuration() });
		placeSource({ editor, assetId: "film", from: at(0), to: at(1), mode: "insert" });
		placeSource({ editor, assetId: "film", from: at(1), to: at(3), mode: "insert" });
		expect(layout(editor.scenes.getActiveScene().tracks.main.elements)).toEqual([["a", 0, 4], ["Film", 4, 5], ["Film", 5, 7]]);
	});

	test("splits a clip that plays at double speed at the right footage", () => {
		const editor = openProject({ assets, tracks: main(video("fast", 0, 4, { retime: { rate: 2 }, sourceDuration: at(10), trimEnd: at(2) })) });
		placeSource({ editor, assetId: "photo", mode: "insert", time: at(1) });
		const [left, , right] = [...editor.scenes.getActiveScene().tracks.main.elements].sort((a, b) => a.startTime - b.startTime);
		expect([left, right].map(({ trimStart, trimEnd }) => [seconds(trimStart), seconds(trimEnd)])).toEqual([[0, 8], [2, 2]]);
	});
});

describe("overwrite", () => {
	test("replaces what is there and moves nothing", () => {
		const editor = openProject({ assets, tracks: { ...main(video("a", 0, 4), video("b", 4, 4)), audio: [audioTrack("music", [["m", 0, 8]])] } });
		placeSource({ editor, assetId: "film", from: at(0), to: at(3), mode: "overwrite", time: at(3) });
		const { tracks } = editor.scenes.getActiveScene();
		expect(layout(tracks.main.elements)).toEqual([["a", 0, 3], ["Film", 3, 6], ["b", 6, 8]]);
		expect(layout(tracks.audio[0].elements)).toEqual([["m", 0, 8]]);
	});

	test("sound takes a free track before it replaces music", () => {
		const free = openProject({ assets, tracks: { ...main(video("a", 0, 8)), audio: [audioTrack("one", [["m", 0, 8]]), audioTrack("two", [["n", 6, 2]])] } });
		placeSource({ editor: free, assetId: "song", from: at(0), to: at(2), mode: "overwrite", time: at(1) });
		expect(layout(free.scenes.getActiveScene().tracks.audio[1].elements)).toEqual([["Song", 1, 3], ["n", 6, 8]]);

		const full = openProject({ assets, tracks: { ...main(video("a", 0, 8)), audio: [audioTrack("one", [["m", 0, 8]])] } });
		placeSource({ editor: full, assetId: "song", from: at(0), to: at(2), mode: "overwrite", time: at(1) });
		expect(layout(full.scenes.getActiveScene().tracks.audio[0].elements)).toEqual([["m", 0, 1], ["Song", 1, 3], ["m", 3, 8]]);
	});
});

describe("append", () => {
	test("goes after the last clip of its own track", () => {
		const editor = openProject({ assets, tracks: { ...main(video("a", 0, 4)), audio: [audioTrack("music", [["m", 0, 9]])] } });
		placeSource({ editor, assetId: "photo", mode: "append" });
		expect(layout(editor.scenes.getActiveScene().tracks.main.elements)).toEqual([["a", 0, 4], ["Photo", 4, 9]]);
	});

	test("adds an audio track when there is none", () => {
		const editor = openProject({ assets, tracks: main(video("a", 0, 4)) });
		const ref = placeSource({ editor, assetId: "song", mode: "append" });
		const [track] = editor.scenes.getActiveScene().tracks.audio;
		expect(track.id).toBe(ref.trackId);
		expect(layout(track.elements)).toEqual([["Song", 0, 60]]);
	});
});

describe("what goes in", () => {
	test("the first clip sets the canvas and frame rate, in the same undo step", () => {
		const editor = openProject({ assets });
		placeSource({ editor, assetId: "film", mode: "insert" });
		expect(editor.project.getActive().settings).toMatchObject({ canvasSize: { width: 1280, height: 720 }, fps: { numerator: 25, denominator: 1 } });
		editor.command.undo();
		expect(editor.project.getActive().settings).toMatchObject({ canvasSize: { width: 1920, height: 1080 }, fps: { numerator: 30, denominator: 1 } });
		expect(editor.timeline.getTotalDuration()).toBe(at(0));
	});

	test("lengths are whole frames, and an empty part or an unknown file is refused", () => {
		const editor = openProject({ assets, tracks: main(video("a", 0, 4)) });
		placeSource({ editor, assetId: "film", from: at(1), to: at(1.99), mode: "append" });
		expect(seconds(editor.timeline.getTotalDuration())).toBeCloseTo(4 + 29 / 30, 6);
		expect(() => placeSource({ editor, assetId: "film", from: at(3), to: at(3), mode: "append" })).toThrow("empty");
		expect(() => placeSource({ editor, assetId: "gone", mode: "append" })).toThrow("media library");
	});

	test("a locked main track is left alone", () => {
		const tracks = main(video("a", 0, 4));
		const editor = openProject({ assets, tracks: { ...tracks, main: { ...tracks.main, locked: true } as SceneTracks["main"] } });
		expect(() => placeSource({ editor, assetId: "film", mode: "append" })).toThrow("locked");
	});

	test("a dropped part lands on its track, or on another when the spot is taken", () => {
		const editor = openProject({ assets, tracks: main(video("a", 0, 4)) });
		dropSource({ editor, assetId: "film", from: at(2), to: at(4), place: { startTime: at(6), trackId: "main", trackIndex: 0 } });
		expect(layout(editor.scenes.getActiveScene().tracks.main.elements)).toEqual([["a", 0, 4], ["Film", 6, 8]]);
		dropSource({ editor, assetId: "film", from: at(2), to: at(4), place: { startTime: at(1), trackId: "main", trackIndex: 0 } });
		const { overlay } = editor.scenes.getActiveScene().tracks;
		expect(layout(overlay[0].elements)).toEqual([["Film", 1, 3]]);
		dropSource({ editor, assetId: "song", from: at(2), to: at(4), place: { startTime: at(1), trackId: null, trackIndex: 2 } });
		expect(layout(editor.scenes.getActiveScene().tracks.audio[0].elements)).toEqual([["Song", 1, 3]]);
	});
});

test("opens a file, and refuses one that is gone", () => {
	const editor = openProject({ assets });
	openInSourceViewer({ editor, assetId: "song" });
	expect(useSourceViewer.getState().assetId).toBe("song");
	closeSourceViewer();
	expect(useSourceViewer.getState().assetId).toBeNull();
	expect(() => openInSourceViewer({ editor, assetId: "gone" })).toThrow("media library");
});
