import { describe, expect, test } from "bun:test";
import { lottieFrame } from "../timing";

const base = { speed: 1, totalFrames: 60, length: 2 };

describe("lottieFrame", () => {
	test("plays through and starts over", () => {
		expect(lottieFrame({ ...base, seconds: 0, end: "loop" })).toBe(0);
		expect(lottieFrame({ ...base, seconds: 1, end: "loop" })).toBe(30);
		expect(lottieFrame({ ...base, seconds: 3, end: "loop" })).toBe(30);
	});
	test("holds the last frame", () => {
		expect(lottieFrame({ ...base, seconds: 9, end: "hold" })).toBe(59);
	});
	test("runs back", () => {
		expect(lottieFrame({ ...base, seconds: 3, end: "bounce" })).toBe(30);
		expect(lottieFrame({ ...base, seconds: 4, end: "bounce" })).toBe(0);
	});
	test("speed counts, and an empty one stays still", () => {
		expect(lottieFrame({ ...base, seconds: 0.5, speed: 2, end: "loop" })).toBe(30);
		expect(lottieFrame({ ...base, seconds: 1, length: 0, end: "loop" })).toBe(0);
	});
});
