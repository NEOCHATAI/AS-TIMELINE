import { describe, expect, test } from "bun:test";
import { adjacentCut, clipsAt, splitTargets } from "@/timeline/edit-targets";
import type { SceneTracks } from "@/timeline/types";

const track = (id: string, ...spans: Array<[string, number, number]>) => ({
	id,
	elements: spans.map(([elementId, startTime, duration]) => ({ id: elementId, startTime, duration })),
});

const tracks = {
	overlay: [track("titles", ["title", 20, 40])],
	main: track("main", ["a", 0, 100], ["b", 100, 100]),
	audio: [track("music", ["song", 0, 300])],
} as unknown as SceneTracks;

const ids = (refs: Array<{ elementId: string }>) => refs.map((ref) => ref.elementId);

describe("what a cut at the playhead applies to", () => {
	test("the main track clip when nothing is selected", () => {
		expect(ids(splitTargets({ tracks, selected: [], time: 30 }))).toEqual(["a"]);
	});

	test("the selected clip when it is under the playhead", () => {
		const selected = [{ trackId: "titles", elementId: "title" }];
		expect(ids(splitTargets({ tracks, selected, time: 30 }))).toEqual(["title"]);
	});

	test("a selection elsewhere does not block the cut", () => {
		const selected = [{ trackId: "titles", elementId: "title" }];
		expect(ids(splitTargets({ tracks, selected, time: 150 }))).toEqual(["b"]);
	});

	test("whatever is there past the end of the main track", () => {
		expect(ids(splitTargets({ tracks, selected: [], time: 250 }))).toEqual(["song"]);
	});

	test("nothing on a clip edge", () => {
		expect(ids(clipsAt({ tracks, time: 100 }))).toEqual(["song"]);
	});
});

describe("jumping between cuts", () => {
	test("moves to the nearest edge on either side", () => {
		expect(adjacentCut({ tracks, time: 30, direction: 1 })).toBe(60);
		expect(adjacentCut({ tracks, time: 30, direction: -1 })).toBe(20);
		expect(adjacentCut({ tracks, time: 100, direction: -1 })).toBe(60);
	});

	test("stops at both ends", () => {
		expect(adjacentCut({ tracks, time: 0, direction: -1 })).toBeNull();
		expect(adjacentCut({ tracks, time: 300, direction: 1 })).toBeNull();
	});
});
