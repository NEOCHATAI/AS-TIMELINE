// Turns a pack item into what the effects and transitions registries hold.

import { decodeLut, lutToRgba } from "@/effects/color/cube-lut";
import type { EffectDefinition, LutTexture } from "@/effects/types";
import type { TransitionDefinition } from "@/transitions/types";
import type { PackItem } from "./types";

const LUT_SHADER = `
vec4 effect(vec2 uv) {
	vec4 c = tex(uv);
	return vec4(mix(c.rgb, applyLut(c.rgb), P(0)), c.a);
}`;

function lutRenderer(item: PackItem): EffectDefinition["renderer"] {
	let cube: LutTexture | null | undefined;
	const load = () => {
		const decoded = decodeLut(item.lut ?? "");
		return decoded ? { key: item.type, size: decoded.size, data: lutToRgba(decoded) } : null;
	};
	return {
		passes: [],
		gpu: {
			shader: LUT_SHADER,
			uniforms: (params) => {
				const strength = Number(params.strength ?? 100);
				return [Number.isFinite(strength) ? strength / 100 : 1];
			},
			lut: () => {
				if (cube === undefined) cube = load();
				return cube;
			},
		},
	};
}

export function effectFromItem(item: PackItem): EffectDefinition {
	return {
		type: item.type,
		name: item.name,
		keywords: item.keywords,
		category: item.category,
		params: item.params,
		sample: item.sample,
		neutral: item.sample ? true : undefined,
		pack: item,
		renderer: item.lut ? lutRenderer(item) : { passes: [], gpu: { shader: "", uniforms: () => [], pack: item } },
	};
}

export function transitionFromItem(item: PackItem): TransitionDefinition {
	return {
		type: item.type,
		name: item.name,
		category: item.category,
		keywords: item.keywords,
		params: item.params,
		pack: item,
		at: () => ({ from: {}, to: {} }),
	};
}
