import { expect, test } from "bun:test";
import type { TProject } from "@/project/types";
import { fromProjectRecord, toProjectRecord } from "./project-record";

const clip = { id: "clip", type: "audio", name: "Song", startTime: 0, duration: 240_000, trimStart: 0, trimEnd: 0, params: {} };
const project = {
	metadata: { id: "p", name: "Holiday", duration: 240_000, createdAt: new Date(1000), updatedAt: new Date(2000) },
	scenes: [
		{
			id: "s",
			name: "Main",
			isMain: true,
			// What later versions add to a scene has to come back too.
			addedLater: { kept: true },
			tracks: {
				overlay: [],
				main: { id: "m", type: "video", name: "Main", elements: [], muted: false, hidden: false },
				audio: [{ id: "a", type: "audio", name: "Audio", muted: false, elements: [{ ...clip, buffer: { length: 5 } }] }],
			},
			bookmarks: [{ time: 120_000, note: "Drop", color: "#ff0000" }],
			createdAt: new Date(3000),
			updatedAt: new Date(4000),
		},
	],
	currentSceneId: "s",
	settings: { fps: { numerator: 30, denominator: 1 }, canvasSize: { width: 1920, height: 1080 }, marks: { s: { in: 0, out: 120_000 } } },
	version: 31,
	timelineViewState: { zoomLevel: 2, scrollLeft: 5, playheadTime: 120_000 },
	transcripts: { film: { language: "en", words: [{ text: "Hello", start: 0.5, end: 0.9, before: [0.4, 0.5], after: [0.9, 1] }], heard: [[0, 4]] } },
} as unknown as TProject;

test("a project comes back from the disk as it was, without decoded sound", () => {
	const record = JSON.parse(JSON.stringify(toProjectRecord({ project })));
	const back = fromProjectRecord({ record });
	const [scene] = project.scenes;
	const [audio] = scene.tracks.audio;
	expect(back).toEqual({
		...project,
		scenes: [{ ...scene, tracks: { ...scene.tracks, audio: [{ ...audio, elements: [clip] }] } }],
	} as unknown as TProject);
	// The open project keeps its sound.
	expect(audio.elements[0]).toHaveProperty("buffer");
});

test("bookmarks from before notes existed still load, broken ones are left out", () => {
	const record = toProjectRecord({ project });
	const bookmarks = [120_000, { time: 240_000 }, null, { note: "no time" }] as never;
	const [scene] = fromProjectRecord({ record: { ...record, scenes: [{ ...record.scenes[0], bookmarks }] } }).scenes;
	expect(scene.bookmarks.map(({ time }) => Number(time))).toEqual([120_000, 240_000]);
});
