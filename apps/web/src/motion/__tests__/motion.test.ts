import { describe, expect, test } from "bun:test";
import { EASE_NAMES, ease } from "../easing";
import { EDGE_MOTIONS, LOOP_MOTIONS } from "../presets";
import { hash, noise, shuffledRanks } from "../random";
import { fitPhases, moveTransform, resolveMotion } from "../resolve-motion";
import { STILL } from "../types";

const SECOND = 120_000;
const DURATION = 4 * SECOND;

describe("easing", () => {
	test("every curve starts at 0 and lands on exactly 1", () => {
		for (const name of EASE_NAMES) {
			expect(ease({ name, progress: 0 })).toBe(0);
			expect(ease({ name, progress: 1 })).toBe(1);
			expect(Math.abs(ease({ name, progress: 0.0001 }))).toBeLessThan(0.01);
			expect(Math.abs(ease({ name, progress: 0.9999 }) - 1)).toBeLessThan(0.01);
		}
	});
	test("overshoot, spring and bounce do what they say", () => {
		const samples = (name: "back-out" | "spring" | "bounce" | "cubic-out") =>
			Array.from({ length: 200 }, (_, i) => ease({ name, progress: i / 199 }));
		expect(Math.max(...samples("back-out"))).toBeGreaterThan(1.05);
		expect(Math.max(...samples("spring"))).toBeGreaterThan(1.02);
		expect(Math.max(...samples("bounce"))).toBeLessThanOrEqual(1);
		expect(Math.max(...samples("cubic-out"))).toBeLessThanOrEqual(1);
	});
});

describe("random", () => {
	test("is repeatable, spread out and seeded", () => {
		expect(hash({ seed: 3, index: 9 })).toBe(hash({ seed: 3, index: 9 }));
		const values = Array.from({ length: 1000 }, (_, index) => hash({ seed: 1, index }));
		const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
		expect(mean).toBeGreaterThan(0.45);
		expect(mean).toBeLessThan(0.55);
	});
	test("noise is continuous", () => {
		for (let at = 0; at < 5; at += 0.01) {
			const step = noise({ seconds: at + 0.001, rate: 2, seed: 4 }) - noise({ seconds: at, rate: 2, seed: 4 });
			expect(Math.abs(step)).toBeLessThan(0.02);
		}
	});
	test("ranks are a permutation and change with the seed", () => {
		const ranks = shuffledRanks({ count: 30, seed: 5 });
		expect([...ranks].sort((a, b) => a - b)).toEqual(Array.from({ length: 30 }, (_, i) => i));
		expect(ranks).not.toEqual(shuffledRanks({ count: 30, seed: 6 }));
	});
});

describe("resolveMotion", () => {
	test("a clip without motion is untouched", () => {
		expect(resolveMotion({ params: {}, localTime: 0, duration: DURATION })).toBe(STILL);
		expect(resolveMotion({ params: { "motion.in": "none" }, localTime: 0, duration: DURATION })).toBe(STILL);
	});
	test("every entrance ends exactly on the clip, and starts away from it", () => {
		for (const { id, duration } of EDGE_MOTIONS) {
			const at = (seconds: number) => resolveMotion({ params: { "motion.in": id }, localTime: seconds * SECOND, duration: DURATION });
			expect(at(duration)).toEqual({ ...STILL });
			expect(at(0)).not.toEqual({ ...STILL });
			const almost = at(duration * 0.999);
			expect(Math.abs(almost.scale * almost.scaleX - 1)).toBeLessThan(0.01);
			expect(Math.abs(almost.dx) + Math.abs(almost.dy)).toBeLessThan(0.01);
			expect(almost.opacity).toBeGreaterThan(0.98);
		}
	});
	test("an exit is the entrance backwards", () => {
		const enter = resolveMotion({ params: { "motion.in": "pop" }, localTime: 0.2 * SECOND, duration: DURATION });
		const exit = resolveMotion({ params: { "motion.out": "pop" }, localTime: DURATION - 0.2 * SECOND, duration: DURATION });
		expect(exit.scale).toBeCloseTo(enter.scale, 6);
		expect(exit.opacity).toBeCloseTo(enter.opacity, 6);
	});
	test("loops are finite, and still at no intensity", () => {
		for (const { id, hasNoStrength } of LOOP_MOTIONS) {
			for (const seconds of [0, 0.3, 1.7, 3.9]) {
				const state = resolveMotion({ params: { "motion.loop": id }, localTime: seconds * SECOND, duration: DURATION });
				expect(Object.values(state).every(Number.isFinite)).toBe(true);
				if (hasNoStrength) continue;
				const off = resolveMotion({ params: { "motion.loop": id, "motion.loop.intensity": 0 }, localTime: seconds * SECOND, duration: DURATION });
				expect(off.dx + off.dy + off.rotate).toBeCloseTo(0, 9);
				expect(off.scale * off.opacity * off.scaleX).toBeCloseTo(1, 9);
			}
		}
	});
	test("a long entrance and exit are squeezed into a short clip", () => {
		expect(fitPhases({ enter: 2, exit: 2, duration: 1 })).toEqual({ enter: 0.5, exit: 0.5 });
		expect(fitPhases({ enter: 0.2, exit: 0.2, duration: 1 })).toEqual({ enter: 0.2, exit: 0.2 });
	});
	test("a bar drawn from the left keeps its left edge", () => {
		const transform = { position: { x: 100, y: 0 }, scaleX: 1, scaleY: 1, rotate: 0 };
		for (const seconds of [0.05, 0.2, 0.4]) {
			const motion = resolveMotion({ params: { "motion.in": "draw-right" }, localTime: seconds * SECOND, duration: DURATION });
			const moved = moveTransform({ transform, motion, canvas: { width: 1920, height: 1080 }, size: { width: 400, height: 10 } });
			expect(moved.position.x - (400 * moved.scaleX) / 2).toBeCloseTo(-100, 6);
		}
	});
});
