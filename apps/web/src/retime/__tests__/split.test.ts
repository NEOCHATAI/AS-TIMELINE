import { describe, expect, test } from "bun:test";
import { getSourceSpanAtClipTime, getSourceTimeAtClipTime, moveRetimeStart } from "@/retime";
import type { RetimeConfig } from "@/timeline";

describe("retime split", () => {
	test("measures source span at a clip time", () => {
		expect(getSourceSpanAtClipTime({ clipTime: 5, retime: { rate: 2 } })).toBe(10);
	});

	test("returns zero for non-positive clip time", () => {
		expect(getSourceSpanAtClipTime({ clipTime: 0 })).toBe(0);
		expect(getSourceSpanAtClipTime({ clipTime: -1 })).toBe(0);
	});

	test("a steady speed is the same on both sides of a cut", () => {
		const retime: RetimeConfig = { rate: 1.5 };
		expect(moveRetimeStart({ retime, sourceDelta: 3 })).toBe(retime);
		expect(moveRetimeStart({ sourceDelta: 3 })).toBeUndefined();
	});

	test("a cut in a ramp changes nothing about when frames are shown", () => {
		const retime: RetimeConfig = {
			rate: 1,
			curve: [
				{ at: 0, rate: 0.5 },
				{ at: 40_000, rate: 4 },
				{ at: 100_000, rate: 1 },
			],
		};
		for (const cut of [1_000, 20_000, 34_567]) {
			const sourceDelta = getSourceTimeAtClipTime({ clipTime: cut, retime });
			const right = moveRetimeStart({ retime, sourceDelta });
			for (const after of [0, 500, 9_000, 30_000]) {
				const whole = getSourceTimeAtClipTime({ clipTime: cut + after, retime });
				const split = sourceDelta + getSourceTimeAtClipTime({ clipTime: after, retime: right });
				expect(Math.abs(whole - split)).toBeLessThan(0.01);
			}
		}
	});
});
