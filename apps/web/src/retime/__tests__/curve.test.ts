import { describe, expect, test } from "bun:test";
import {
	cleanCurve,
	curveClipTime,
	curveRateAt,
	curveSourceTime,
	fitRamp,
	footageLength,
	getFileTimeAtClipTime,
	reverseFootage,
	SPEED_RAMPS,
	type SpeedPoint,
} from "@/retime";

const curve: SpeedPoint[] = [
	{ at: 0, rate: 1 },
	{ at: 30_000, rate: 4 },
	{ at: 60_000, rate: 0.25 },
	{ at: 90_000, rate: 1 },
];

describe("speed curves", () => {
	test("start at the clip's first frame", () => {
		expect(curveSourceTime({ points: curve, clip: 0 })).toBe(0);
		expect(curveSourceTime({ points: curve.map(({ at, rate }) => ({ at: at - 12_345, rate })), clip: 0 })).toBeCloseTo(0, 5);
	});

	test("the footage played is the speed added up", () => {
		const end = curveClipTime({ points: curve, source: 90_000 });
		const steps = 60_000;
		let sum = 0;
		for (let i = 0; i < steps; i++) sum += (curveRateAt({ points: curve, clip: ((i + 0.5) / steps) * end }) * end) / steps;
		expect(Math.abs(sum - 90_000)).toBeLessThan(1);
	});

	test("both directions agree, also outside the points", () => {
		for (const source of [-20_000, -1, 0, 1, 14_999, 30_000, 45_678, 89_999, 90_000, 200_000]) {
			const clip = curveClipTime({ points: curve, source });
			expect(Math.abs(curveSourceTime({ points: curve, clip }) - source)).toBeLessThan(0.001);
		}
	});

	test("time never stands still or runs back", () => {
		let last = -1;
		const end = curveClipTime({ points: curve, source: 90_000 });
		for (let clip = 0; clip <= end; clip += end / 5000) {
			const source = curveSourceTime({ points: curve, clip });
			expect(source).toBeGreaterThan(last);
			last = source;
		}
	});

	test("the points keep their speed", () => {
		for (const { at, rate } of curve) {
			expect(curveRateAt({ points: curve, clip: curveClipTime({ points: curve, source: at }) })).toBeCloseTo(rate, 3);
		}
	});

	test("bad points are put right", () => {
		expect(cleanCurve([{ at: 0, rate: 1 }])).toBeUndefined();
		expect(cleanCurve([{ at: 5, rate: 99 }, { at: 0, rate: 0.001 }, { at: 5, rate: 2 }, { at: 9, rate: Number.NaN }])).toEqual([
			{ at: 0, rate: 0.1 },
			{ at: 5, rate: 10 },
		]);
	});

	test("every ready-made ramp fits a clip", () => {
		for (const { points } of SPEED_RAMPS) {
			const fitted = fitRamp({ points, sourceSpan: 240_000 });
			expect(fitted?.at(0)?.at).toBe(0);
			expect(fitted?.at(-1)?.at).toBe(240_000);
		}
	});
});

describe("playing backwards", () => {
	const clip = { duration: 40_000, trimStart: 10_000, trimEnd: 50_000, retime: { rate: 1 } };

	test("shows the same stretch of the file, last frame first", () => {
		const turned = { ...clip, ...reverseFootage(clip) };
		expect(footageLength(turned)).toBe(footageLength(clip));
		expect(getFileTimeAtClipTime({ footage: turned, clipTime: 0 })).toBe(50_000);
		expect(getFileTimeAtClipTime({ footage: turned, clipTime: 40_000 })).toBe(10_000);
	});

	test("turning twice gives the clip back", () => {
		const turned = { ...clip, ...reverseFootage(clip) };
		expect(reverseFootage(turned)).toEqual({ trimStart: 10_000, trimEnd: 50_000, retime: undefined });
	});

	test("a ramp is turned around with the footage", () => {
		const duration = curveClipTime({ points: curve, source: 90_000 });
		const ramped = { duration, trimStart: 0, trimEnd: 10_000, retime: { rate: 1, curve } };
		const turned = { ...ramped, ...reverseFootage(ramped) };
		for (const share of [0, 0.2, 0.5, 0.9, 1]) {
			const forwards = getFileTimeAtClipTime({ footage: ramped, clipTime: share * duration });
			const backwards = getFileTimeAtClipTime({ footage: turned, clipTime: (1 - share) * duration });
			expect(Math.abs(forwards - backwards)).toBeLessThan(2);
		}
	});
});
