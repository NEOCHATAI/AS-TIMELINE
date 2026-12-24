import { describe, expect, test } from "bun:test";
import {
	bakeCurves,
	cleanPoints,
	evaluateCurve,
	identityCurves,
	isIdentityCurves,
	parseCurves,
} from "../curves";

describe("curves", () => {
	test("the default curve returns its input", () => {
		const baked = bakeCurves(identityCurves());
		for (const i of [0, 1, 64, 128, 200, 255]) {
			expect(baked[i * 4]).toBeCloseTo(i / 255, 4);
			expect(baked[i * 4 + 1]).toBeCloseTo(i / 255, 4);
			expect(baked[i * 4 + 2]).toBeCloseTo(i / 255, 4);
		}
		expect(isIdentityCurves(identityCurves())).toBe(true);
	});

	test("passes through its points and never overshoots between them", () => {
		const points: Array<[number, number]> = [[0, 0], [0.3, 0.1], [0.7, 0.9], [1, 1]];
		for (const [x, y] of points) expect(evaluateCurve(points, x)).toBeCloseTo(y, 6);
		let previous = -1;
		for (let i = 0; i <= 200; i++) {
			const value = evaluateCurve(points, i / 200);
			expect(value).toBeGreaterThanOrEqual(previous - 1e-9);
			expect(value).toBeGreaterThanOrEqual(0);
			expect(value).toBeLessThanOrEqual(1);
			previous = value;
		}
	});

	test("master is applied after the channel curve", () => {
		const set = identityCurves();
		set.r = [[0, 0], [1, 0.5]];
		set.m = [[0, 0], [0.5, 0.25], [1, 1]];
		const baked = bakeCurves(set);
		// Red at 1.0 becomes 0.5, then the master maps 0.5 to 0.25.
		expect(baked[255 * 4]).toBeCloseTo(0.25, 3);
		// Green only gets the master curve.
		expect(baked[255 * 4 + 1]).toBeCloseTo(1, 3);
	});

	test("bad input falls back to a safe curve", () => {
		expect(isIdentityCurves(parseCurves("not json"))).toBe(true);
		expect(cleanPoints([[2, -1], [0.5, 0.5]])).toEqual([[0.5, 0.5], [1, 0]]);
		expect(cleanPoints([])).toEqual([[0, 0], [1, 1]]);
		expect(cleanPoints([[0.5, 0.5], [0.5, 0.9]])).toHaveLength(2);
	});
});
