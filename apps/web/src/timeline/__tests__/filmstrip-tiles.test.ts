import { describe, expect, test } from "bun:test";
import { filmstripTiles } from "@/timeline/filmstrip-tiles";

const clip = {
	fromPx: 0,
	toPx: 1000,
	clipWidthPx: 1000,
	tileWidthPx: 100,
	pixelsPerSecond: 50,
	sourceStartSec: 0,
	sourceDurationSec: 20,
};

describe("filmstrip slots", () => {
	test("each slot shows a frame from its own two seconds", () => {
		const times = filmstripTiles(clip).map((tile) => tile.timeMs);
		expect(times).toEqual([0, 2000, 4000, 6000, 8000, 10000, 12000, 14000, 16000, 18000]);
	});

	test("a trimmed clip starts on its own first frame", () => {
		const [first, second] = filmstripTiles({ ...clip, sourceStartSec: 3 });
		expect(first.timeMs).toBe(3000);
		expect(second.timeMs).toBeGreaterThanOrEqual(5000);
		expect(second.timeMs).toBeLessThan(7000);
	});

	test("a 2x clip covers twice as much of the source", () => {
		const times = filmstripTiles({ ...clip, retime: { rate: 2 }, sourceDurationSec: 40 }).map((tile) => tile.timeMs);
		expect(times.slice(0, 3)).toEqual([0, 4000, 8000]);
	});

	test("only the part on screen is asked for", () => {
		const tiles = filmstripTiles({ ...clip, fromPx: 450, toPx: 650 });
		expect(tiles.map((tile) => tile.x)).toEqual([400, 500, 600]);
	});

	test("zooming in reuses frames already decoded", () => {
		const wide = filmstripTiles(clip).map((tile) => tile.timeMs);
		const close = filmstripTiles({ ...clip, pixelsPerSecond: 100, clipWidthPx: 2000, toPx: 2000 }).map((tile) => tile.timeMs);
		for (const time of wide) expect(close).toContain(time);
	});

	test("never asks past the last frame", () => {
		const tiles = filmstripTiles({ ...clip, sourceDurationSec: 5 });
		expect(Math.max(...tiles.map((tile) => tile.timeMs))).toBe(4950);
	});
});
