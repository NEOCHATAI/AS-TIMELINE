// Turns the inputs a shader declares into ordinary, keyframable settings.

import type { ParamDefinition } from "@/params";
import type { PackUniform } from "./types";

/** A slider step that gives about a hundred stops: 1, 0.1, 0.05, 0.01 ... */
export function niceStep(min: number, max: number): number {
	const span = Math.abs(max - min);
	if (!(span > 0)) return 0.01;
	const raw = span / 100;
	const power = 10 ** Math.floor(Math.log10(raw));
	const step = [1, 2, 5, 10].map((unit) => unit * power).find((unit) => unit >= raw * 0.999) ?? power;
	return Number(Math.min(1, step).toPrecision(1));
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** A range for a number nobody gave one for, judged by its default. */
export function guessRange(value: number): { min: number; max: number } {
	if (value >= 0 && value <= 1) return { min: 0, max: 1 };
	const top = Math.abs(value) * 4;
	const max = Number(top.toPrecision(top >= 10 ? 2 : 1));
	return value < 0 ? { min: -max, max } : { min: 0, max };
}

export function numberSetting({
	key,
	label,
	value,
	min,
	max,
	whole,
}: {
	key: string;
	label: string;
	value: number;
	min?: unknown;
	max?: unknown;
	whole?: boolean;
}): ParamDefinition {
	const guess = guessRange(value);
	let low = finite(min) ? min : Math.min(guess.min, value);
	let high = finite(max) ? max : Math.max(guess.max, value);
	if (low > high) [low, high] = [high, low];
	if (whole) [low, high] = [Math.round(low), Math.round(high)];
	return {
		key,
		label,
		type: "number",
		default: Math.min(high, Math.max(low, whole ? Math.round(value) : value)),
		min: low,
		max: high,
		step: whole ? 1 : niceStep(low, high),
	};
}

const channel = (value: number) =>
	Math.round(Math.min(1, Math.max(0, value)) * 255)
		.toString(16)
		.padStart(2, "0");

export const toHex = (rgb: readonly number[]) => `#${[0, 1, 2].map((i) => channel(rgb[i] ?? 0)).join("")}`;

/** Red, green, blue and (when the text has one) alpha. */
export function parseHex(text: string): { rgb: [number, number, number]; alpha: number | null } {
	const match = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(text.trim());
	if (!match) return { rgb: [0, 0, 0], alpha: null };
	const value = Number.parseInt(match[1], 16);
	return {
		rgb: [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255],
		alpha: match[2] ? Number.parseInt(match[2], 16) / 255 : null,
	};
}

/** The numbers to send for one uniform. */
export function uniformValues(uniform: PackUniform, params: Record<string, unknown>, defaults: Record<string, unknown>): number[] {
	const read = (key: string) => params[key] ?? defaults[key];
	if (uniform.from.kind === "color") {
		const { rgb, alpha } = parseHex(String(read(uniform.from.param) ?? ""));
		return uniform.type === "vec4" ? [...rgb, alpha ?? uniform.from.alpha] : rgb;
	}
	return uniform.from.values.map((value) => {
		if (typeof value === "number") return value;
		const found = read(value.param);
		const number = typeof found === "boolean" ? Number(found) : Number(found);
		if (Number.isFinite(number)) return number;
		const fallback = Number(defaults[value.param]);
		return Number.isFinite(fallback) ? fallback : 0;
	});
}

/** Keys must be unique, and the generator settings below are taken. */
export function uniqueKey(wanted: string, taken: Set<string>): string {
	let key = wanted;
	for (let i = 2; taken.has(key); i++) key = `${wanted}_${i}`;
	taken.add(key);
	return key;
}

export const GENERATOR_BLENDS = ["normal", "screen", "multiply", "overlay", "add", "soft-light", "difference"] as const;

/** Every background can go over or under the clip, blended and faded. */
export const GENERATOR_SETTINGS: ParamDefinition[] = [
	{
		key: "pack_place",
		label: "Placement",
		type: "select",
		default: "over",
		options: [
			{ value: "over", label: "Over the clip" },
			{ value: "under", label: "Behind the clip" },
		],
	},
	{
		key: "pack_blend",
		label: "Blend",
		type: "select",
		default: "normal",
		options: GENERATOR_BLENDS.map((value) => ({
			value,
			label: value.charAt(0).toUpperCase() + value.slice(1).replace("-", " "),
		})),
	},
	{ key: "pack_opacity", label: "Opacity", type: "number", default: 100, min: 0, max: 100, step: 1 },
];

export const buildDefaults = (params: readonly ParamDefinition[]) =>
	Object.fromEntries(params.map((param) => [param.key, param.default]));
