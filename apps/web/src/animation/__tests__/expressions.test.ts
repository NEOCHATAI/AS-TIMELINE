import { describe, expect, test } from "bun:test";
import type { ElementAnimations } from "@/animation/types";
import { getParamChannelLayout, type NumberParamDefinition } from "@/params";

const { mediaTime, TICKS_PER_SECOND } = await import("@/wasm");
const {
	clampAnimationsToDuration,
	cloneAnimations,
	getEditableScalarChannels,
	getElementKeyframes,
	getPathExpression,
	hasKeyframesForPath,
	isPathAnimated,
	removeElementKeyframe,
	resolveAnimationPathValueAtTime,
	resolveValueBeforeExpression,
	retimeElementKeyframe,
	setChannel,
	setPathExpression,
	splitAnimationsAtTime,
	upsertPathKeyframe,
} = await import("@/animation");

const PARAM: NumberParamDefinition = { key: "x", label: "X", type: "number", default: 0, min: -1000, step: 0.01 };
const PATH = "transform.positionX";
const at = (seconds: number) => mediaTime({ ticks: Math.round(seconds * TICKS_PER_SECOND) });

const addKey = (animations: ElementAnimations | undefined, seconds: number, value: number) =>
	upsertPathKeyframe({
		animations,
		propertyPath: PATH,
		time: at(seconds),
		value,
		channelLayout: getParamChannelLayout({ param: PARAM }),
		coerceValue: ({ value: next }) => next,
	});
const withFormula = (expression: string, animations?: ElementAnimations, limits = {}) =>
	setPathExpression({
		animations,
		propertyPath: PATH,
		expression,
		context: { duration: at(10), fps: 30, ...limits },
	});
const read = (animations: ElementAnimations | undefined, seconds: number, fallbackValue = 5) =>
	resolveAnimationPathValueAtTime({ animations, propertyPath: PATH, localTime: at(seconds), fallbackValue });
const formulaOf = (animations: ElementAnimations | undefined) => getPathExpression({ animations, propertyPath: PATH });
const keysOf = (animations: ElementAnimations | undefined) => getElementKeyframes({ animations });

describe("a formula on a setting", () => {
	test("works without keyframes and draws none", () => {
		const animations = withFormula("value + time * 10");
		expect(read(animations, 2)).toBeCloseTo(25);
		expect(keysOf(animations)).toHaveLength(0);
		expect(hasKeyframesForPath({ animations, propertyPath: PATH })).toBe(false);
		expect(isPathAnimated({ animations, propertyPath: PATH })).toBe(true);
		expect(getEditableScalarChannels({ animations, propertyPath: PATH })?.channels ?? []).toHaveLength(0);
	});

	test("works on top of keyframes", () => {
		const animations = withFormula("value * 2", addKey(addKey(undefined, 0, 0), 2, 10));
		expect(read(animations, 1)).toBeCloseTo(10);
		expect(
			resolveValueBeforeExpression({ animations, propertyPath: PATH, localTime: at(1), fallbackValue: 5 }),
		).toBeCloseTo(5);
	});

	test("broken text leaves the setting alone", () => {
		expect(read(withFormula("value +"), 1)).toBe(5);
	});

	test("stays when keyframes are added, removed and replaced", () => {
		const one = addKey(withFormula("value + 1"), 1, 20);
		expect(formulaOf(one)).toBe("value + 1");
		expect(read(one, 1)).toBeCloseTo(21);
		const [key] = keysOf(one);
		const none = removeElementKeyframe({ animations: one, propertyPath: PATH, keyframeId: key.id });
		expect(formulaOf(none)).toBe("value + 1");
		expect(keysOf(none)).toHaveLength(0);
		expect(read(none, 1)).toBe(6);
		expect(formulaOf(setChannel({ animations: one, propertyPath: PATH, componentKey: "value", channel: undefined }))).toBe("value + 1");
	});

	test("moving a keyframe keeps the formula", () => {
		const animations = withFormula("value + 1", addKey(undefined, 1, 20));
		const [key] = keysOf(animations);
		const moved = retimeElementKeyframe({ animations, propertyPath: PATH, keyframeId: key.id, time: at(2) });
		expect(formulaOf(moved)).toBe("value + 1");
		expect(keysOf(moved)[0].time).toBe(at(2));
	});

	test("is taken off by an empty text, and keyframes stay", () => {
		expect(withFormula("", withFormula("value"))).toBeUndefined();
		const keyed = withFormula("", withFormula("time", addKey(undefined, 1, 20)));
		expect(formulaOf(keyed)).toBe("");
		expect(keysOf(keyed)).toHaveLength(1);
	});

	test("survives copying and saving", () => {
		const animations = withFormula("wiggle(3, 40)", addKey(undefined, 1, 20));
		const copy = cloneAnimations({ animations, shouldRegenerateKeyframeIds: true });
		expect(read(copy, 1.234)).toBe(read(animations, 1.234));
		expect(read(JSON.parse(JSON.stringify(animations)), 1.234)).toBe(read(animations, 1.234));
		expect(formulaOf(cloneAnimations({ animations: withFormula("time") }))).toBe("time");
	});

	test("stops at the setting's limits, and angles go round", () => {
		expect(read(withFormula("time * 100", undefined, { min: 0, max: 50 }), 2)).toBe(50);
		const spin = setPathExpression({
			animations: undefined,
			propertyPath: "transform.rotate",
			expression: "time * 90",
			context: { min: -360, max: 360 },
		});
		const angle = (seconds: number) =>
			resolveAnimationPathValueAtTime({
				animations: spin,
				propertyPath: "transform.rotate",
				localTime: at(seconds),
				fallbackValue: 0,
			});
		expect(angle(1)).toBeCloseTo(90);
		expect(((angle(9) % 360) + 360) % 360).toBeCloseTo(90);
		expect(Math.abs(angle(9))).toBeLessThanOrEqual(360);
	});
});

describe("cutting and trimming", () => {
	const keyed = addKey(addKey(undefined, 0, 0), 2, 40);
	const cases: Array<[string, ElementAnimations | undefined]> = [
		["wiggle(3, 40)", undefined],
		["value + sin(time * 4) * 20", undefined],
		["linear(time, 0, duration, 0, 100)", undefined],
		["frame", undefined],
		["value + time", keyed],
		['loopOut("cycle")', keyed],
		['loopOut("pingpong")', keyed],
		['loopOut("offset")', keyed],
		["valueAtTime(time - 0.5)", keyed],
	];
	const moments = Array.from({ length: 60 }, (_, index) => index / 6 + 0.013);

	test.each(cases)("%s goes on across cuts", (expression, keys) => {
		const whole = withFormula(expression, keys);
		for (const cut of [1.1, 3.7]) {
			const { leftAnimations, rightAnimations } = splitAnimationsAtTime({ animations: whole, splitTime: at(cut) });
			// Cutting the second half again has to keep adding up.
			const again = splitAnimationsAtTime({ animations: rightAnimations, splitTime: at(2) });
			for (const moment of moments) {
				const expected = read(whole, moment);
				const actual =
					moment < cut
						? read(leftAnimations, moment)
						: moment < cut + 2
							? read(again.leftAnimations, moment - cut)
							: read(again.rightAnimations, moment - cut - 2);
				expect(actual).toBeCloseTo(expected, 2);
			}
		}
	});

	test("both halves keep the formula and get no made-up keyframes", () => {
		const { leftAnimations, rightAnimations } = splitAnimationsAtTime({
			animations: withFormula("wiggle(1, 5)"),
			splitTime: at(1),
		});
		for (const half of [leftAnimations, rightAnimations]) {
			expect(formulaOf(half)).toBe("wiggle(1, 5)");
			expect(keysOf(half)).toHaveLength(0);
		}
	});

	test("editing a half's keyframes counts there", () => {
		const { rightAnimations } = splitAnimationsAtTime({ animations: withFormula("value", keyed), splitTime: at(3) });
		expect(read(addKey(rightAnimations, 0, 99), 0)).toBeCloseTo(99);
	});

	test("trimming keeps the formula and tells it the new length", () => {
		const trimmed = clampAnimationsToDuration({ animations: withFormula("duration"), duration: at(4) });
		expect(read(trimmed, 1)).toBeCloseTo(4);
		const { rightAnimations } = splitAnimationsAtTime({ animations: withFormula("wiggle(1, 5)"), splitTime: at(3) });
		const shorter = clampAnimationsToDuration({ animations: rightAnimations, duration: at(2) });
		expect(read(shorter, 1)).toBe(read(rightAnimations, 1));
	});
});
