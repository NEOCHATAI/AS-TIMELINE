import { describe, expect, test } from "bun:test";
import { isAngle, keepWithinLimits } from "@/expressions/angles";
import { evaluateExpression, findExpressionProblem } from "@/expressions/evaluate";
import { buildExpressionPresets } from "@/expressions/presets";

const SETTINGS = [
	{ key: "transform.positionX", min: -10_000, step: 1, default: 0 },
	{ key: "transform.scaleX", min: 0.01, step: 0.01, default: 1 },
	{ key: "transform.rotate", min: -360, max: 360, step: 1, default: 0 },
	{ key: "opacity", min: 0, max: 1, step: 0.01, default: 1 },
	{ key: "volume", min: -60, max: 20, step: 0.1, default: 0 },
	{ key: "blur", min: 0, max: 100, step: 1, default: 0 },
];

describe("ready-made formulas", () => {
	test.each(SETTINGS)("$key: all can be read, change over time and stay within the limits", (setting) => {
		for (const { id, expression } of buildExpressionPresets({ setting })) {
			expect(findExpressionProblem({ expression })).toBeNull();
			const values = Array.from({ length: 200 }, (_, index) => {
				const time = index / 40;
				const curve = (at: number) => setting.default + Math.min(1, Math.max(0, at));
				return evaluateExpression({
					expression,
					scope: {
						time,
						value: curve(time),
						duration: 5,
						fps: 30,
						seed: setting.key,
						valueAtTime: curve,
						keyframeRange: () => ({ first: 0, last: 1 }),
					},
				});
			});
			expect({ id, moves: new Set(values).size > 1 }).toEqual({ id, moves: true });
		}
	});

	test("bounce in ends on the setting itself", () => {
		for (const setting of SETTINGS) {
			const preset = buildExpressionPresets({ setting }).find(({ id }) => id === "bounce");
			const value = evaluateExpression({
				expression: preset?.expression ?? "",
				scope: { time: 2, value: 7, duration: 5, fps: 30, seed: "", valueAtTime: () => 7, keyframeRange: () => null },
			});
			expect(value).toBeCloseTo(7);
		}
	});

	test("only angles get a spin", () => {
		const spins = SETTINGS.filter((setting) => buildExpressionPresets({ setting }).some(({ id }) => id === "spin"));
		expect(spins.map(({ key }) => key)).toEqual(["transform.rotate"]);
	});
});

test("angles go round, other settings stop", () => {
	expect(isAngle({ name: "gradient.angle", min: -360, max: 360 })).toBe(true);
	// Bends text into a circle: further than all the way round means nothing.
	expect(isAngle({ name: "curve", min: -360, max: 360 })).toBe(false);
	expect(keepWithinLimits({ name: "hue", min: -180, max: 180, value: 190 })).toBe(-170);
	expect(keepWithinLimits({ name: "hue", min: -180, max: 180, value: -190 })).toBe(170);
	expect(keepWithinLimits({ name: "blur", min: 0, max: 100, value: 1e9 })).toBe(100);
	expect(keepWithinLimits({ name: "blur", value: 1e9 })).toBe(1e9);
});
