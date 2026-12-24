import { describe, expect, test } from "bun:test";
import { findHolds, type Look, pathAt, pathOf, PLACES, shotsOf } from "../calm-path";

// A 16:9 picture shown in 9:16: the window is under a third of the width.
const WINDOW = (360 * 9) / 16;
const ROOM = 640 - WINDOW;

/** What scoresOf makes of a person of this width whose middle is at `x`. */
function scoresFor(x: number, width = 52): Float32Array {
	return Float32Array.from({ length: PLACES }, (_, place) => {
		const middle = WINDOW / 2 + (place / (PLACES - 1)) * ROOM;
		let sum = 0;
		for (let part = 0; part < 13; part++) {
			const away = Math.abs(x + ((part + 0.5) / 13 - 0.5) * width - middle) / (WINDOW / 2);
			if (away < 1) sum += 1 - 0.4 * away * away;
		}
		return sum / 13;
	});
}
const looksFor = (seconds: number, x: (time: number) => number): Look[] =>
	Array.from({ length: Math.round(seconds * 5) }, (_, index) => ({ time: index / 5, length: 0.2, scores: scoresFor(x(index / 5)), after: index === 0 ? "new" : "same" }));

/** Where the person stands in the window over time: 0.5 is the middle, 0 and 1 its edges. */
function seenAt(seconds: number, x: (time: number) => number) {
	const path = pathOf({ shot: shotsOf(findHolds(looksFor(seconds, x)))[0], room: ROOM / WINDOW });
	const at = Array.from({ length: Math.floor(seconds * 10) }, (_, tenth) => {
		const time = tenth / 10;
		return (x(time) - pathAt({ path, time }).value * ROOM) / WINDOW;
	});
	return { path, at, worst: Math.max(...at.map((place) => Math.abs(place - 0.5))) };
}

describe("somebody who walks on and on", () => {
	for (const [seconds, name] of [[3, "fast"], [6, "at ease"], [15, "slowly"]] as const) {
		test(`${name}, through the whole picture: the window goes along`, () => {
			const { path, worst } = seenAt(seconds, (time) => 90 + (460 * time) / seconds);
			expect(worst).toBeLessThan(0.3);
			// In one go: it never turns round, and never stops on the way.
			const values = Array.from({ length: seconds * 10 }, (_, tenth) => pathAt({ path, time: tenth / 10 }));
			for (let i = 1; i < values.length; i++) expect(values[i].value).toBeGreaterThanOrEqual(values[i - 1].value - 1e-9);
			const middle = values.slice(Math.round(values.length * 0.3), Math.round(values.length * 0.7));
			expect(Math.min(...middle.map(({ slope }) => slope))).toBeGreaterThan(0.2 / seconds);
		});
	}

	test("the other way round is the mirror image", () => {
		const right = seenAt(4, (time) => 90 + 115 * time);
		const left = seenAt(4, (time) => 550 - 115 * time);
		for (const [i, place] of right.at.entries()) expect(left.at[i]).toBeCloseTo(1 - place, 1);
	});

	test("pacing up and down a little doesn't make it follow", () => {
		const { path } = seenAt(12, (time) => 320 + 35 * Math.sin(time * 1.6));
		expect(new Set(path.map(({ value }) => value)).size).toBe(1);
	});

	test("standing, a walk, standing: still before and after", () => {
		const { path, worst } = seenAt(12, (time) => 100 + 440 * Math.min(1, Math.max(0, (time - 4) / 3)));
		expect(worst).toBeLessThan(0.36);
		expect(pathAt({ path, time: 2 }).slope).toBe(0);
		expect(pathAt({ path, time: 10 }).slope).toBe(0);
	});
});
