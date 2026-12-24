// Finds the settings of "Basic correction" and "Color wheels" that give one
// picture the look of another. The shaders' own maths is run on the picture's
// colours, compared with the reference, and the settings are improved step by
// step (Levenberg-Marquardt least squares). Every setting costs a little and has
// a limit, so the gentlest grade that does the job wins and a picture of
// something quite different can't ruin the clip.

import { clamp, type Rgb, smoothstep } from "@/grading/color-math";
import { basicMap, type BasicValues, type ColorMap, NEUTRAL_BASIC, NEUTRAL_WHEELS, wheelFor, type WheelValues, wheelsMap, whiteBalanceFor, whiteBalanceGains } from "@/grading/grade-math";
import { findLight, gainsOf, type Light } from "@/grading/light-vote";
import { type Colors, mapColors } from "@/grading/samples";
import { findSkin, type Look, lookOf } from "./look";

export interface MatchedGrade {
	basic: BasicValues;
	wheels: WheelValues;
}

export const NO_MATCH: MatchedGrade = { basic: { ...NEUTRAL_BASIC }, wheels: { ...NEUTRAL_WHEELS } };

/** More colours than this don't change the answer. */
const MAX_COLORS = 1400;

interface Knob {
	/** A usual amount. Settings are counted in these while solving. */
	unit: number;
	/** The most, both ways. */
	limit: number;
}
const BASIC_KNOBS = {
	temperature: { unit: 40, limit: 100 },
	tint: { unit: 25, limit: 60 },
	exposure: { unit: 0.8, limit: 1.6 },
	contrast: { unit: 25, limit: 80 },
	saturation: { unit: 25, limit: 50 },
	highlights: { unit: 30, limit: 50 },
	shadows: { unit: 30, limit: 50 },
	whites: { unit: 30, limit: 50 },
	blacks: { unit: 30, limit: 60 },
} satisfies Partial<Record<keyof BasicValues, Knob>>;
/** Each wheel has a push in two directions and a level. */
const PUSH: Knob = { unit: 0.12, limit: 0.32 };
const LEVEL: Knob = { unit: 12, limit: 45 };
const WHEELS = ["sh", "md", "hi"] as const;

type BasicKey = keyof typeof BASIC_KNOBS;
const BASIC_KEYS = Object.keys(BASIC_KNOBS) as BasicKey[];
const KNOBS: Knob[] = [...BASIC_KEYS.map((key) => BASIC_KNOBS[key]), ...WHEELS.flatMap(() => [PUSH, PUSH, LEVEL])];

/** What using a setting costs. Wheels cost more: what the basic settings can do, they do. */
const COST = KNOBS.map((_, i) => (i < 5 ? 0.004 : i < BASIC_KEYS.length ? 0.016 : 0.02));

function gradeFrom(settings: ArrayLike<number>): MatchedGrade {
	const at = (i: number) => settings[i] * KNOBS[i].unit;
	const basic: BasicValues = { ...NEUTRAL_BASIC };
	for (const [i, key] of BASIC_KEYS.entries()) basic[key] = NEUTRAL_BASIC[key] + at(i);
	const wheels: WheelValues = { ...NEUTRAL_WHEELS };
	for (const [i, name] of WHEELS.entries()) {
		const first = BASIC_KEYS.length + i * 3;
		const [x, y] = [at(first), at(first + 1)];
		// Two directions at right angles in the plane where red, green and blue add up to nothing.
		const { hue, amount } = wheelFor([x * 0.8165, -x * 0.4082 + y * 0.7071, -x * 0.4082 - y * 0.7071] as Rgb);
		wheels[`${name}Hue`] = hue;
		wheels[`${name}Amt`] = amount * 100;
		wheels[`${name}Lvl`] = at(first + 2);
	}
	return { basic, wheels };
}

/** Goes from the clip's value to the reference's, but not further than `most`. */
function pull({ from, to, most }: { from: number; to: number; most: number }): number {
	return from + (to - from) / (1 + (Math.abs(to - from) / most) ** 4) ** 0.25;
}

/** Light that turns the clip's into the reference's, and how sure that is. Unlike means, it doesn't care what is in the pictures. */
function lightChange({ own, reference }: { own: Colors; reference: Colors }): { change: Light; sure: number } {
	const [from, to] = [findLight(own), findLight(reference)];
	if (!from || !to) return { change: { warm: 0, green: 0 }, sure: 0 };
	const sure = smoothstep(0.003, 0.01, Math.min(from.support, to.support));
	// As much of it as the sliders may do, in the same direction.
	for (let share = 1; share > 0; share -= 0.05) {
		const change = { warm: (to.light.warm - from.light.warm) * share, green: (to.light.green - from.light.green) * share };
		const { temperature, tint } = balanceOf(change);
		if (Math.abs(temperature) <= BASIC_KNOBS.temperature.limit && Math.abs(tint) <= BASIC_KNOBS.tint.limit) return { change, sure };
	}
	return { change: { warm: 0, green: 0 }, sure };
}

const balanceOf = ({ warm, green }: Light) => whiteBalanceFor(gainsOf({ warm: -warm, green: -green }));

/** What to aim for: the reference, but never too far from what the clip is. */
function goalOf({ own, reference }: { own: Look; reference: Look }): Look {
	const light = (from: number, to: number) => pull({ from, to, most: 0.42 });
	const color = (from: number, to: number) => pull({ from, to, most: 0.09 });
	return {
		shades: own.shades.map((value, i) => light(value, reference.shades[i])),
		leans: own.leans.map(([a, b], i) => [color(a, reference.leans[i][0]), color(b, reference.leans[i][1])]),
		colorful: own.colorful.map((value, i) => Math.exp(pull({ from: Math.log(value + 0.004), to: Math.log(reference.colorful[i] + 0.004), most: 0.6 })) - 0.004),
		// Without skin to compare with, people should at least not turn green or blue.
		skin: own.skin && (reference.skin ? [light(own.skin[0], reference.skin[0]), color(own.skin[1], reference.skin[1]), color(own.skin[2], reference.skin[2])] : own.skin),
		lost: Math.max(own.lost, reference.lost) + 0.01,
	};
}

/** Black and white say more about the look than what lies between, which depends on what is in the picture. */
const WEIGHTS = { shades: [0.45, 0.1, 0.1, 0.12, 0.1, 0.1, 0.45], leans: 1.3, colorful: 0.8, skin: [0.15, 1, 1], lost: 0.6, light: 0.45 } as const;
const LEAST = { light: 0.012, color: 0.004 } as const;

/** A difference this small mostly comes from what is in the pictures, not from their look, and isn't worth a change. */
const beyond = (difference: number, least: number) => difference ** 3 / (difference ** 2 + least ** 2);

function misses({ look, goal, trust }: { look: Look; goal: Look; trust: number }): number[] {
	const out: number[] = [];
	for (const [i, value] of look.shades.entries()) out.push(beyond(value - goal.shades[i], LEAST.light) * WEIGHTS.shades[i]);
	for (const [i, [a, b]] of look.leans.entries()) out.push(beyond(a - goal.leans[i][0], LEAST.color) * trust, beyond(b - goal.leans[i][1], LEAST.color) * trust);
	for (const [i, value] of look.colorful.entries()) out.push(beyond(value - goal.colorful[i], LEAST.color) * WEIGHTS.colorful);
	if (goal.skin && look.skin) for (let i = 0; i < 3; i++) out.push(beyond(look.skin[i] - goal.skin[i], i === 0 ? LEAST.light : LEAST.color) * WEIGHTS.skin[i]);
	out.push(Math.max(0, look.lost - goal.lost) * WEIGHTS.lost);
	return out;
}

export function matchColors({
	colors,
	reference,
	between,
	after,
}: {
	/** The clip's colours as "Basic correction" gets them. */
	colors: Colors;
	/** The colours of the picture to look like. */
	reference: Colors;
	/** What the clip's other colour tools do between "Basic correction" and "Color wheels", and after both. */
	between?: ColorMap | null;
	after?: ColorMap | null;
}): MatchedGrade {
	const own = thinned(colors);
	const aim = thinned(reference);
	const { change, sure } = lightChange({ own, reference: aim });
	const { temperature, tint } = balanceOf(change);
	// Skin is looked for in the reference's light, or a beige wall in lamplight would count as well.
	const skin = findSkin(mapColors({ colors: own, maps: [basicMap({ temperature: temperature * sure, tint: tint * sure })] }));
	const lookWith = (settings: ArrayLike<number>) => {
		const { basic, wheels } = gradeFrom(settings);
		return lookOf({ colors: mapColors({ colors: own, maps: [basicMap(basic), between, wheelsMap(wheels), after] }), skin });
	};
	const neutral = new Float64Array(KNOBS.length);
	const goal = goalOf({ own: lookWith(neutral), reference: lookOf({ colors: aim }) });
	const trust = WEIGHTS.leans * (1 - 0.5 * sure);
	const errors = (settings: ArrayLike<number>) => {
		const { basic } = gradeFrom(settings);
		const [red, green, blue] = whiteBalanceGains(basic).map(Math.log);
		return [
			...misses({ look: lookWith(settings), goal, trust }),
			((red - blue) / 2 - change.warm) * WEIGHTS.light * sure,
			(green - (red + blue) / 2 - change.green) * WEIGHTS.light * sure,
			...KNOBS.map((_, i) => settings[i] * COST[i]),
		];
	};

	// The basic settings alone first, from the right light: a good place to start for all of them together.
	const start = Float64Array.from(neutral);
	start[0] = (temperature / BASIC_KNOBS.temperature.unit) * sure;
	start[1] = (tint / BASIC_KNOBS.tint.unit) * sure;
	const basicOnly = KNOBS.map((_, i) => i).filter((i) => i < 5);
	const rough = improve({ settings: start, free: basicOnly, errors, rounds: 10 });
	const settings = improve({ settings: rough, free: KNOBS.map((_, i) => i), errors, rounds: 14 });
	return tidy(gradeFrom(settings));
}

const sumOfSquares = (values: readonly number[]) => values.reduce((sum, value) => sum + value * value, 0);

function improve({
	settings,
	free,
	errors,
	rounds,
}: {
	settings: Float64Array;
	free: readonly number[];
	errors: (settings: ArrayLike<number>) => number[];
	rounds: number;
}): Float64Array {
	let current = Float64Array.from(settings);
	let now = errors(current);
	let cost = sumOfSquares(now);
	let caution = 0.01;
	const nudge = 0.04;
	for (let round = 0; round < rounds; round++) {
		const slopes = free.map((index) => {
			const moved = Float64Array.from(current);
			moved[index] += nudge;
			const then = errors(moved);
			return then.map((value, i) => (value - now[i]) / nudge);
		});
		const normal = slopes.map((a) => slopes.map((b) => a.reduce((sum, value, i) => sum + value * b[i], 0)));
		const downhill = slopes.map((slope) => -slope.reduce((sum, value, i) => sum + value * now[i], 0));
		let isBetter = false;
		for (let attempt = 0; attempt < 5 && !isBetter; attempt++) {
			const step = solveLinear({ matrix: normal.map((row, i) => row.map((value, j) => (i === j ? value * (1 + caution) + 1e-9 : value))), right: downhill });
			const next = Float64Array.from(current);
			for (const [i, index] of free.entries()) {
				const most = KNOBS[index].limit / KNOBS[index].unit;
				next[index] = clamp(current[index] + clamp(step[i], -0.8, 0.8), -most, most);
			}
			const then = errors(next);
			const cheaper = sumOfSquares(then);
			if (cheaper < cost) {
				isBetter = true;
				const gain = (cost - cheaper) / cost;
				[current, now, cost] = [next, then, cheaper];
				caution = Math.max(1e-4, caution / 4);
				if (gain < 0.002) return current;
			} else {
				caution *= 6;
			}
		}
		if (!isBetter) return current;
	}
	return current;
}

/** Gaussian elimination with pivoting. */
function solveLinear({ matrix, right }: { matrix: number[][]; right: number[] }): number[] {
	const size = right.length;
	const rows = matrix.map((row, i) => [...row, right[i]]);
	for (let column = 0; column < size; column++) {
		let best = column;
		for (let row = column + 1; row < size; row++) if (Math.abs(rows[row][column]) > Math.abs(rows[best][column])) best = row;
		[rows[column], rows[best]] = [rows[best], rows[column]];
		const lead = rows[column][column];
		if (Math.abs(lead) < 1e-14) continue;
		for (let row = column + 1; row < size; row++) {
			const factor = rows[row][column] / lead;
			for (let i = column; i <= size; i++) rows[row][i] -= factor * rows[column][i];
		}
	}
	const out = new Array<number>(size).fill(0);
	for (let row = size - 1; row >= 0; row--) {
		let value = rows[row][size];
		for (let i = row + 1; i < size; i++) value -= rows[row][i] * out[i];
		out[row] = Math.abs(rows[row][row]) < 1e-14 ? 0 : value / rows[row][row];
	}
	return out;
}

function thinned(colors: Colors): Colors {
	const count = colors.length / 3;
	if (count <= MAX_COLORS) return colors;
	const out = new Float32Array(MAX_COLORS * 3);
	for (let i = 0; i < MAX_COLORS; i++) {
		const from = Math.floor(((i + 0.5) * count) / MAX_COLORS) * 3;
		out.set(colors.subarray(from, from + 3), i * 3);
	}
	return out;
}

/** The match at part of its strength, in the steps of the sliders. */
export function atStrength({ grade, strength }: { grade: MatchedGrade; strength: number }): MatchedGrade {
	const { basic, wheels } = grade;
	const share = strength / 100;
	return tidy({
		basic: Object.fromEntries(Object.entries(basic).map(([key, value]) => [key, NEUTRAL_BASIC[key as keyof BasicValues] + (value - NEUTRAL_BASIC[key as keyof BasicValues]) * share])) as unknown as BasicValues,
		wheels: Object.fromEntries(Object.entries(wheels).map(([key, value]) => [key, key.endsWith("Hue") ? value : value * share])) as unknown as WheelValues,
	});
}

function tidy({ basic, wheels }: MatchedGrade): MatchedGrade {
	const round = <T extends object>(values: T) => Object.fromEntries(Object.entries(values).map(([key, value]: [string, number]) => [key, (key === "exposure" ? Math.round(value * 20) / 20 : Math.round(value)) + 0])) as T;
	return { basic: round(basic), wheels: round(wheels) };
}
