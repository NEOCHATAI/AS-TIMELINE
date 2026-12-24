// Builds effect definitions from a short description of their settings, and
// wires each setting to the shader as p_<key>.

import type {
	CurveTexture,
	EffectDefinition,
	LutTexture,
} from "@/effects/types";
import { MAX_PARAMS } from "@/services/renderer/fx/shader-source";
import type { ParamDefinition, ParamValue, ParamValues } from "@/params";
import { bakeCurves, isIdentityCurves, parseCurves } from "@/effects/color/curves";
import { decodeLut, lutToRgba } from "@/effects/color/cube-lut";

type Spec =
	| { kind: "number"; key: string; label: string; def: number; min: number; max: number; step: number; scale: number }
	| { kind: "bool"; key: string; label: string; def: boolean }
	| { kind: "choice"; key: string; label: string; def: string; options: Array<[string, string]> }
	| { kind: "color"; key: string; label: string; def: string }
	| { kind: "widget"; key: string; label: string; def: string; widget: "curve" | "lut" };

/** A slider. The shader gets value / scale (100 turns -100..100 into -1..1). */
export const num = (
	key: string,
	label: string,
	def: number,
	min: number,
	max: number,
	{ step = 1, scale = 100 }: { step?: number; scale?: number } = {},
): Spec => ({ kind: "number", key, label, def, min, max, step, scale });

export const bool = (key: string, label: string, def = false): Spec => ({ kind: "bool", key, label, def });

export const choice = (
	key: string,
	label: string,
	def: string,
	options: Array<[string, string]>,
): Spec => ({ kind: "choice", key, label, def, options });

export const color = (key: string, label: string, def: string): Spec => ({ kind: "color", key, label, def });

export const widget = (
	key: string,
	label: string,
	def: string,
	kind: "curve" | "lut",
): Spec => ({ kind: "widget", key, label, def, widget: kind });

function hexToRgb(hex: string): [number, number, number] {
	const match = /^#?([0-9a-f]{6})/i.exec(hex.trim());
	if (!match) return [0, 0, 0];
	const value = Number.parseInt(match[1], 16);
	return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

const asNumber = (value: ParamValue | undefined, fallback: number) => {
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : fallback;
};

function toParam(spec: Spec): ParamDefinition {
	switch (spec.kind) {
		case "number":
			return { key: spec.key, label: spec.label, type: "number", default: spec.def, min: spec.min, max: spec.max, step: spec.step };
		case "bool":
			return { key: spec.key, label: spec.label, type: "boolean", default: spec.def };
		case "choice":
			return {
				key: spec.key,
				label: spec.label,
				type: "select",
				default: spec.def,
				options: spec.options.map(([value, label]) => ({ value, label })),
			};
		case "color":
			return { key: spec.key, label: spec.label, type: "color", default: spec.def };
		case "widget":
			return { key: spec.key, label: spec.label, type: "text", default: spec.def, widget: spec.widget, keyframable: false };
	}
}

/** Numbers each setting takes up in the shader's P() array. */
const slots = (spec: Spec) => (spec.kind === "color" ? 3 : spec.kind === "widget" ? 0 : 1);

export function proEffect({
	type,
	name,
	category,
	keywords,
	params,
	shader,
	passes,
	sample,
	neutral,
	curveParam,
	lutParam,
}: {
	type: string;
	name: string;
	category: string;
	keywords: string[];
	params: Spec[];
	shader: string;
	passes?: number;
	/** What the thumbnail and tests use when the defaults change nothing. */
	sample?: ParamValues;
	neutral?: boolean;
	/** Setting that holds tone curves. */
	curveParam?: string;
	/** Setting that holds an imported colour cube. */
	lutParam?: string;
}): EffectDefinition {
	let slot = 0;
	const defines: string[] = [];
	for (const spec of params) {
		if (spec.kind === "color") {
			defines.push(`#define p_${spec.key} vec3(P(${slot}), P(${slot + 1}), P(${slot + 2}))`);
		} else if (spec.kind !== "widget") {
			defines.push(`#define p_${spec.key} P(${slot})`);
		}
		slot += slots(spec);
	}
	if (slot > MAX_PARAMS) throw new Error(`Effect ${type} uses ${slot} numbers; the limit is ${MAX_PARAMS}`);

	const uniforms = (values: ParamValues) =>
		params.flatMap((spec): number[] => {
			const value = values[spec.key];
			switch (spec.kind) {
				case "number":
					return [asNumber(value, spec.def) / spec.scale];
				case "bool":
					return [(value === undefined ? spec.def : Boolean(value)) ? 1 : 0];
				case "choice": {
					const index = spec.options.findIndex(([option]) => option === String(value ?? spec.def));
					return [Math.max(0, index)];
				}
				case "color":
					return hexToRgb(String(value ?? spec.def));
				case "widget":
					return [];
			}
		});

	const curve = curveParam
		? (values: ParamValues): CurveTexture | null => {
				const text = String(values[curveParam] ?? "");
				const set = parseCurves(text);
				return isIdentityCurves(set) ? null : { key: text, data: bakeCurves(set) };
			}
		: undefined;

	const lutCache = new Map<string, LutTexture | null>();
	const lut = lutParam
		? (values: ParamValues): LutTexture | null => {
				const text = String(values[lutParam] ?? "");
				if (!text) return null;
				if (!lutCache.has(text)) {
					const decoded = decodeLut(text);
					lutCache.set(text, decoded ? { key: text, size: decoded.size, data: lutToRgba(decoded) } : null);
					if (lutCache.size > 4) lutCache.delete(lutCache.keys().next().value as string);
				}
				return lutCache.get(text) ?? null;
			}
		: undefined;

	return {
		type,
		name,
		category,
		keywords,
		params: params.map(toParam),
		sample,
		neutral,
		renderer: {
			passes: [],
			gpu: {
				shader: `${defines.join("\n")}\n${shader}`,
				uniforms,
				passes,
				curve,
				lut,
			},
		},
	};
}
