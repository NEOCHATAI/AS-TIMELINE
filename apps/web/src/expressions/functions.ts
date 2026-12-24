import { bounce, type EasingName, elastic, remap } from "./easing";
import { LOOP_MODES, loopKeyframes } from "./loops";
import { hashSeed, layeredNoise, randomAt, smoothNoise } from "./noise";
import type { ExpressionScope } from "./scope";

export interface FunctionCall {
	args: readonly number[];
	scope: ExpressionScope;
	/** Which call this is within the formula, so random() + random() adds two different numbers. */
	callIndex: number;
}

export interface ExpressionFunction {
	name: string;
	/** How many things it can be given. */
	counts: readonly number[];
	/** When set, it takes one of these words instead of numbers; `args[0]` is the word's place in the list. */
	words?: readonly string[];
	run: (call: FunctionCall) => number;
}

const NOISE_SEED = 20_011;
const MANY = Array.from({ length: 12 }, (_, index) => index + 1);

const plain = (name: string, run: (x: number) => number): ExpressionFunction => ({
	name,
	counts: [1],
	run: ({ args }) => run(args[0]),
});

/** ease(t, a, b) goes over t from 0 to 1; ease(t, tMin, tMax, a, b) over any stretch. */
const easing = (name: EasingName): ExpressionFunction => ({
	name,
	counts: [3, 5],
	run: ({ args }) =>
		args.length === 3
			? remap({ easing: name, t: args[0], tMin: 0, tMax: 1, a: args[1], b: args[2] })
			: remap({ easing: name, t: args[0], tMin: args[1], tMax: args[2], a: args[3], b: args[4] }),
});

const loop = (name: string, direction: "in" | "out"): ExpressionFunction => ({
	name,
	counts: [0, 1],
	words: LOOP_MODES,
	run: ({ args, scope }) => loopKeyframes({ direction, mode: LOOP_MODES[args[0] ?? 0], scope }),
});

const FUNCTIONS: readonly ExpressionFunction[] = [
	{
		name: "wiggle",
		counts: [2, 3, 4],
		run: ({ args: [frequency, amount, seed = 0, octaves = 1], scope }) =>
			scope.value +
			amount *
				layeredNoise({
					seed: hashSeed({ text: scope.seed, seed }),
					x: scope.time * frequency,
					octaves,
				}),
	},
	loop("loopIn", "in"),
	loop("loopOut", "out"),
	easing("linear"),
	easing("ease"),
	easing("easeIn"),
	easing("easeOut"),
	{
		name: "random",
		counts: [0, 1, 2, 3],
		run: ({ args, scope, callIndex }) => {
			const [low, high] = args.length < 2 ? [0, args[0] ?? 1] : args;
			const seed = args.length === 3 ? args[2] : -1 - callIndex;
			return low + (high - low) * randomAt({ seed: hashSeed({ text: scope.seed, seed }), index: 0 });
		},
	},
	plain("noise", (x) => smoothNoise({ seed: NOISE_SEED, x })),
	{
		name: "clamp",
		counts: [3],
		run: ({ args: [x, a, b] }) => Math.min(Math.max(a, b), Math.max(Math.min(a, b), x)),
	},
	// Unlike %, never negative for a positive divisor, so it keeps counting round before zero too.
	{ name: "mod", counts: [2], run: ({ args: [a, b] }) => a - b * Math.floor(a / b) },
	plain("round", Math.round),
	plain("floor", Math.floor),
	plain("ceil", Math.ceil),
	plain("abs", Math.abs),
	{ name: "min", counts: MANY, run: ({ args }) => Math.min(...args) },
	{ name: "max", counts: MANY, run: ({ args }) => Math.max(...args) },
	{ name: "pow", counts: [2], run: ({ args: [a, b] }) => a ** b },
	plain("sqrt", Math.sqrt),
	plain("sin", Math.sin),
	plain("cos", Math.cos),
	plain("tan", Math.tan),
	{ name: "atan2", counts: [2], run: ({ args: [y, x] }) => Math.atan2(y, x) },
	plain("exp", Math.exp),
	plain("log", Math.log),
	plain("sign", Math.sign),
	plain("degreesToRadians", (degrees) => (degrees * Math.PI) / 180),
	plain("radiansToDegrees", (radians) => (radians * 180) / Math.PI),
	plain("bounce", bounce),
	plain("elastic", elastic),
	{ name: "valueAtTime", counts: [1], run: ({ args, scope }) => scope.valueAtTime(args[0]) },
];

/** By name in lower case: capitals are easy to get wrong and never mean anything else here. */
export const EXPRESSION_FUNCTIONS: ReadonlyMap<string, ExpressionFunction> = new Map(
	FUNCTIONS.map((definition) => [definition.name.toLowerCase(), definition]),
);

export const EXPRESSION_NAMES: ReadonlyMap<string, (scope: ExpressionScope) => number> = new Map<
	string,
	(scope: ExpressionScope) => number
>([
	["time", ({ time }) => time],
	["value", ({ value }) => value],
	["duration", ({ duration }) => duration],
	// The little extra keeps a time that is a hair short of a frame on that frame.
	["frame", ({ time, fps }) => Math.floor(time * fps + 1e-4)],
	["fps", ({ fps }) => fps],
	["pi", () => Math.PI],
	["true", () => 1],
	["false", () => 0],
]);
