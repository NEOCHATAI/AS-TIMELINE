import { describe, expect, test } from "bun:test";
import { cutsFromDifferences, frameDifference } from "../scene-cuts";

const timeline = (length: number) => Array.from({ length }, (_, i) => i / 30);
const quiet = (length: number) => Array.from({ length }, (_, i) => 0.01 + 0.004 * Math.sin(i));

describe("scene cuts", () => {
	test("finds hard cuts at the right frames", () => {
		const differences = quiet(300);
		for (const frame of [60, 150, 240]) differences[frame] = 0.4;
		expect(cutsFromDifferences({ differences, times: timeline(300) })).toEqual([2, 5, 8]);
	});

	test("a whip pan is movement, not twenty cuts", () => {
		const differences = quiet(300);
		for (let i = 100; i < 130; i++) differences[i] = 0.25 + 0.03 * Math.sin(i * 2);
		expect(cutsFromDifferences({ differences, times: timeline(300) })).toEqual([]);
	});

	test("soft cuts only count when asked for", () => {
		const differences = quiet(120);
		differences[60] = 0.06;
		const times = timeline(120);
		expect(cutsFromDifferences({ differences, times, sensitivity: 0.2 })).toEqual([]);
		expect(cutsFromDifferences({ differences, times, sensitivity: 1 })).toEqual([2]);
	});

	test("two flashes right after each other make one shot change", () => {
		const differences = quiet(120);
		differences[60] = 0.5;
		differences[66] = 0.45;
		expect(cutsFromDifferences({ differences, times: timeline(120), sensitivity: 1 })).toHaveLength(1);
	});

	test("difference runs from identical to opposite", () => {
		const black = [0, 0, 0, 255, 0, 0, 0, 255];
		const white = [255, 255, 255, 255, 255, 255, 255, 255];
		expect(frameDifference(black, black)).toBe(0);
		expect(frameDifference(black, white)).toBe(1);
	});
});
