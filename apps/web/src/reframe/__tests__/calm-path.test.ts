import { describe, expect, test } from "bun:test";
import { type Boundary, cutPath, findHolds, type Look, pathAt, type PathPoint, pathOf, PLACES, shotsOf } from "../calm-path";

/** A subject at `where` (0..1), as sharp as real ones are. */
const scoresFor = (where: number) => Float32Array.from({ length: PLACES }, (_, place) => 0.2 + 0.6 * Math.exp(-(((place / (PLACES - 1) - where) / 0.25) ** 2)));

const looksFor = (seconds: number, where: (time: number) => number, boundaryAt: (time: number) => Boundary = () => "same"): Look[] =>
	Array.from({ length: Math.round(seconds * 5) }, (_, index) => ({ time: index / 5, length: 0.2, scores: scoresFor(where(index / 5)), after: index === 0 ? "new" : boundaryAt(index / 5) }));

const pathFor = (looks: Look[], room = 2): PathPoint[] => pathOf({ shot: shotsOf(findHolds(looks))[0], room });
const movesIn = (path: PathPoint[]) => path.filter((point, index) => index > 0 && Math.abs(point.value - path[index - 1].value) > 1e-6).length;
const speedOf = (path: PathPoint[], seconds: number) => Math.max(...Array.from({ length: seconds * 30 }, (_, frame) => Math.abs(pathAt({ path, time: frame / 30 }).slope)));

describe("calm framing", () => {
	test("somebody who sits and gestures doesn't move the picture", () => {
		const path = pathFor(looksFor(20, (time) => 0.6 + 0.07 * Math.sin(time * 2.3) + 0.05 * Math.sin(time * 7.1)));
		expect(movesIn(path)).toBe(0);
		expect(path[0].value).toBeCloseTo(0.6, 1);
	});

	test("somebody who looks out of the side for a moment isn't chased", () => {
		expect(movesIn(pathFor(looksFor(12, (time) => (time > 5 && time < 5.5 ? 0.95 : 0.4))))).toBe(0);
	});

	test("a walk to the other side is one move: still, eased, still", () => {
		const path = pathFor(looksFor(12, (time) => (time < 4 ? 0.1 : time > 7 ? 0.9 : 0.1 + ((time - 4) / 3) * 0.8)));
		expect(pathAt({ path, time: 2 })).toMatchObject({ slope: 0 });
		expect(pathAt({ path, time: 2 }).value).toBeCloseTo(0.1, 1);
		expect(pathAt({ path, time: 10 }).value).toBeCloseTo(0.9, 1);
		// The subject stays well inside on the way.
		for (let time = 4; time < 7; time += 0.2) expect(Math.abs(pathAt({ path, time }).value - (0.1 + ((time - 4) / 3) * 0.8))).toBeLessThan(0.25);
		// It never goes back, and never gets faster than the walk asks for.
		for (let time = 0; time < 12; time += 0.1) expect(pathAt({ path, time: time + 0.1 }).value).toBeGreaterThanOrEqual(pathAt({ path, time }).value - 1e-9);
		expect(speedOf(path, 12)).toBeLessThan(0.75);
		// Few enough keyframes to change by hand.
		expect(path.length).toBeLessThan(9);
	});

	test("another subject on the other side: one slow move, not a jump", () => {
		const path = pathFor(looksFor(10, (time) => (time < 5 ? 0.1 : 0.9)));
		expect(movesIn(path)).toBe(1);
		expect(speedOf(path, 10)).toBeLessThan(1);
		expect(pathAt({ path, time: 5 }).value).toBeGreaterThan(0.3);
		expect(pathAt({ path, time: 5 }).value).toBeLessThan(0.7);
	});

	test("a new shot starts at its own place at once", () => {
		const shots = shotsOf(findHolds(looksFor(8, (time) => (time < 4 ? 0.1 : 0.9), (time) => (time === 4 ? "new" : "same"))));
		expect(shots).toHaveLength(2);
		expect(shots.map((shot) => shot.length)).toEqual([1, 1]);
		expect(shots[0][0]).toMatchObject({ from: 0, to: 4 });
		expect(shots[1][0].place).toBeGreaterThan(0.8);
	});

	test("a jump cut in one take keeps the frame when the speaker hardly moved", () => {
		const shots = shotsOf(findHolds(looksFor(8, (time) => (time < 4 ? 0.5 : 0.56), (time) => (time === 4 ? "jump" : "same"))));
		expect(shots.map(([{ place }]) => place)).toEqual([shots[0][0].place, shots[0][0].place]);
	});

	test("a jump cut to another place goes there", () => {
		const shots = shotsOf(findHolds(looksFor(8, (time) => (time < 4 ? 0.1 : 0.9), (time) => (time === 4 ? "jump" : "same"))));
		expect(shots[1][0].place - shots[0][0].place).toBeGreaterThan(0.6);
	});

	test("nothing to see: the middle", () => {
		const looks = looksFor(3, () => 0).map((look) => ({ ...look, scores: new Float32Array(PLACES).fill(0.3) }));
		expect(findHolds(looks)).toEqual([expect.objectContaining({ place: 0.5 })]);
		expect(findHolds([])).toEqual([]);
	});

	test("a move cut in two goes on exactly as it was", () => {
		const path = pathFor(looksFor(12, (time) => (time < 4 ? 0.1 : time > 7 ? 0.9 : 0.1 + ((time - 4) / 3) * 0.8)));
		const [first, second] = [cutPath({ path, from: 0, to: 5.5 }), cutPath({ path, from: 5.5, to: 12 })];
		for (let time = 0; time <= 12; time += 0.05) {
			const part = time <= 5.5 ? first : second;
			expect(pathAt({ path: part, time }).value).toBeCloseTo(pathAt({ path, time }).value, 6);
		}
		// Where nothing moves, one point is enough.
		expect(cutPath({ path, from: 0, to: 2 })).toHaveLength(1);
	});

	test("ten minutes take no time", () => {
		const looks = looksFor(600, (time) => 0.5 + 0.4 * Math.sin(time / 6));
		const start = performance.now();
		pathFor(looks);
		// About 0.3 s here. More than this means it no longer grows with the length alone.
		expect(performance.now() - start).toBeLessThan(2500);
	});
});
