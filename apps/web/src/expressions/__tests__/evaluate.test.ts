import { describe, expect, test } from "bun:test";
import { evaluateExpression, findExpressionProblem } from "@/expressions/evaluate";
import { EXPRESSION_FUNCTIONS } from "@/expressions/functions";
import { MAX_EXPRESSION_LENGTH } from "@/expressions/parser";
import type { ExpressionScope } from "@/expressions/scope";

const scope = (patch: Partial<ExpressionScope> = {}): ExpressionScope => ({
	time: 0,
	value: 100,
	duration: 5,
	fps: 30,
	seed: "transform.positionX",
	valueAtTime: () => 100,
	keyframeRange: () => null,
	...patch,
});
const run = (expression: string, patch?: Partial<ExpressionScope>) => {
	expect(findExpressionProblem({ expression })).toBeNull();
	return evaluateExpression({ expression, scope: scope(patch) });
};
const problem = (expression: string) => findExpressionProblem({ expression })?.message ?? "";

describe("sums", () => {
	test.each([
		["1 + 2 * 3", 7],
		["(1 + 2) * 3", 9],
		["10 - 4 - 3", 3],
		["12 / 3 / 2", 2],
		["2 ^ 3 ^ 2", 512],
		["2 ** 3", 8],
		["-2 ^ 2", -4],
		["2 ^ -1", 0.5],
		["7 % 4", 3],
		["-7 % 4", -3],
		["mod(-7, 4)", 1],
		["1 + 2 < 4", 1],
		["1 < 2 == 1", 1],
		["3 >= 3 && 2 != 2", 0],
		["0 || 5", 5],
		["1 || 0 && 0", 1],
		["!0 + 1", 2],
		["1 > 2 ? 10 : 2 > 1 ? 20 : 30", 20],
		[".5 + 1.5e1", 15.5],
		["true ? 1 : 2", 1],
	])("%s", (expression, expected) => {
		expect(run(expression)).toBeCloseTo(expected, 10);
	});

	test("names", () => {
		const at = { time: 1.5, value: 8, duration: 4, fps: 24 };
		expect(run("time + value + duration + fps", at)).toBe(37.5);
		expect(run("frame", at)).toBe(36);
		expect(run("PI")).toBe(Math.PI);
	});

	test("the last line is the answer, and comments are skipped", () => {
		expect(run("let size = 20; // big\nlet twice = size * 2;\ntwice + value")).toBe(140);
		expect(run("a = 2\nb = a + 1\na * b")).toBe(6);
		expect(run("/* note */ value")).toBe(100);
	});

	test("formulas written the After Effects way", () => {
		expect(run("Math.sin(Math.PI / 2)")).toBe(1);
		expect(run("var amp = 3;\nMath.round(amp * 1.5);")).toBe(5);
	});
});

describe("functions", () => {
	test.each([
		["round(2.5)", 3],
		["floor(-1.2)", -2],
		["ceil(1.2)", 2],
		["abs(-3)", 3],
		["min(4, 2, 3)", 2],
		["max(4, 2, 9)", 9],
		["pow(2, 5)", 32],
		["sqrt(81)", 9],
		["sin(0)", 0],
		["cos(0)", 1],
		["tan(0)", 0],
		["atan2(1, 1)", Math.PI / 4],
		["exp(0)", 1],
		["log(exp(2))", 2],
		["sign(-9)", -1],
		["clamp(12, 0, 10)", 10],
		["clamp(-2, 10, 0)", 0],
		["degreesToRadians(180)", Math.PI],
		["radiansToDegrees(PI)", 180],
		["linear(1, 0, 2, 0, 100)", 50],
		["linear(9, 0, 2, 0, 100)", 100],
		["linear(-1, 0, 2, 0, 100)", 0],
		["linear(0.25, 0, 8)", 2],
		["ease(1, 0, 2, 0, 100)", 50],
		["ease(0.5, 0, 2, 0, 100)", 15.625],
		["easeIn(1, 0, 2, 0, 100)", 25],
		["easeOut(1, 0, 2, 0, 100)", 75],
		["bounce(0)", 0],
		["bounce(1)", 1],
		["bounce(7)", 1],
		["elastic(0)", 0],
		["elastic(1)", 1],
		["valueAtTime(1)", 100],
		["loopOut()", 100],
		['loopIn("offset")', 100],
	])("%s", (expression, expected) => {
		expect(run(expression)).toBeCloseTo(expected, 10);
	});

	test("wiggle stays within its amount, moves smoothly and has its own rhythm per setting", () => {
		const at = (time: number, seed = "transform.positionX") => run("wiggle(3, 40)", { time, seed });
		const values = Array.from({ length: 600 }, (_, index) => at(index / 60));
		expect(Math.max(...values)).toBeLessThanOrEqual(140);
		expect(Math.min(...values)).toBeGreaterThanOrEqual(60);
		expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(30);
		const steps = values.slice(1).map((value, index) => Math.abs(value - values[index]));
		expect(Math.max(...steps)).toBeLessThan(12);
		expect(at(1.3)).toBe(at(1.3));
		expect(at(1.3)).not.toBe(at(1.3, "transform.positionY"));
	});

	test("a chosen seed gives another wiggle", () => {
		const at = { time: 0.7 };
		expect(run("wiggle(3, 40, 1)", at)).not.toBe(run("wiggle(3, 40, 2)", at));
		expect(run("wiggle(3, 40, 1, 4)", at)).not.toBe(run("wiggle(3, 40, 1)", at));
	});

	test("random holds still, stays in range and differs per call", () => {
		expect(run("random()", { time: 0 })).toBe(run("random()", { time: 3 }));
		expect(run("random() == random()")).toBe(0);
		expect(run("random(5, 6)")).toBeGreaterThanOrEqual(5);
		expect(run("random(5, 6)")).toBeLessThan(6);
		expect(run("random(0, 100, floor(time))", { time: 1 })).not.toBe(run("random(0, 100, floor(time))", { time: 2 }));
	});

	test("noise is smooth and within -1 and 1", () => {
		const values = Array.from({ length: 500 }, (_, index) => run("noise(time)", { time: index / 50 }));
		expect(Math.max(...values.map(Math.abs))).toBeLessThanOrEqual(1);
		expect(Math.abs(values[10] - values[11])).toBeLessThan(0.1);
	});

	test("names can be typed in any case", () => {
		expect(run("DegreesToRadians(180) == pi && TIME == time")).toBe(1);
		expect(EXPRESSION_FUNCTIONS.get("valueattime")?.name).toBe("valueAtTime");
	});
});

describe("loops", () => {
	// 0 at one second, 10 at two seconds.
	const curve = (time: number) => Math.min(1, Math.max(0, time - 1)) * 10;
	const at = (expression: string, time: number) =>
		run(expression, {
			time,
			value: curve(time),
			valueAtTime: curve,
			keyframeRange: () => ({ first: 1, last: 2 }),
		});

	test("after the last keyframe", () => {
		expect(at('loopOut("cycle")', 1.5)).toBeCloseTo(5);
		expect(at('loopOut("cycle")', 3.25)).toBeCloseTo(2.5);
		expect(at('loopOut("pingpong")', 2.25)).toBeCloseTo(7.5);
		expect(at('loopOut("pingpong")', 3.25)).toBeCloseTo(2.5);
		expect(at('loopOut("offset")', 3.25)).toBeCloseTo(22.5);
		expect(at('loopOut("continue")', 4)).toBeCloseTo(30);
	});

	test("before the first keyframe", () => {
		expect(at('loopIn("cycle")', 0.25)).toBeCloseTo(2.5);
		expect(at('loopIn("pingpong")', 0.25)).toBeCloseTo(7.5);
		expect(at('loopIn("offset")', 0.25)).toBeCloseTo(-7.5);
		expect(at('loopIn("continue")', 0)).toBeCloseTo(-10);
		expect(at('loopIn("cycle")', 1.5)).toBeCloseTo(5);
	});
});

describe("mistakes", () => {
	test.each([
		["1 +", 'Something is missing after "+" (at the end).'],
		["sin(time", 'sin is missing its closing ")" (at the end).'],
		["(1 + 2", 'A closing ")" is missing (at the end).'],
		["1 2", '"2" can\'t come after "1" (character 3).'],
		["speed * 2", 'A formula doesn\'t know "speed" (character 1).'],
		["value +\nfoo", 'A formula doesn\'t know "foo" (line 2, character 1).'],
		["wiggle(3)", "wiggle needs 2 to 4 numbers, not 1 (character 1)."],
		["sin", "sin needs brackets after it (character 1)."],
		["time(2)", '"time" is a number'],
		["value # 2", '"#" doesn\'t belong in a formula (character 7).'],
		['loopOut("bounce")', 'loopOut doesn\'t know "bounce" (character 9). Use "cycle", "pingpong", "offset" or "continue"'],
		['"hello"', '"hello" is text'],
		['loopOut("cycle)', "This text is missing its closing quote (character 9)."],
		["let time = 2; time", '"time" already means something (character 5).'],
		["time > 1 ? 5", 'After "?" there should be a ":"'],
		["value = 3", '"value" already means something'],
		["if (time > 1) 5", "To choose, write"],
		["", "The formula is empty"],
	])("%s", (expression, message) => {
		expect(problem(expression)).toContain(message);
	});

	test("nothing outside the formula can be reached", () => {
		for (const expression of ["window", "constructor", "toString()", "__proto__", "this", "globalThis.x", "value.constructor", "a => 1"]) {
			expect(problem(expression)).not.toBe("");
		}
	});

	test("limits on length and nesting", () => {
		expect(problem("1".padEnd(MAX_EXPRESSION_LENGTH + 1, " "))).toContain("too long");
		expect(problem(`${"(".repeat(200)}1${")".repeat(200)}`)).toContain("inside each other");
		expect(problem(`${"-".repeat(500)}1`)).toContain("inside each other");
		expect(problem(`1${"^1".repeat(500)}`)).toContain("inside each other");
	});

	test("a broken formula or one without an answer leaves the value alone", () => {
		for (const expression of ["1 +", "1 / 0", "sqrt(-1)", "0 / 0", "log(0)"]) {
			expect(evaluateExpression({ expression, scope: scope() })).toBe(100);
		}
	});
});

test("10,000 wiggles take less than 50 ms", () => {
	const round = () => {
		const start = performance.now();
		for (let index = 0; index < 10_000; index++) {
			evaluateExpression({ expression: "wiggle(3, 40)", scope: scope({ time: index / 60 }) });
		}
		return performance.now() - start;
	};
	round();
	// The best of a few, as other programs share this machine.
	expect(Math.min(round(), round(), round())).toBeLessThan(50);
});
