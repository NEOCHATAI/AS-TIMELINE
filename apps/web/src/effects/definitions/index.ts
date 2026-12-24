import { effectsRegistry } from "../registry";
import type { EffectDefinition } from "../types";
import { blurEffectDefinition } from "./blur";
import { colorEffectDefinitions } from "./gpu-color";
import { filterEffectDefinitions } from "./gpu-filters";
import { gpuEffectDefinitions } from "./gpu-effects";
import { cameraDefinition } from "@/space/camera-effect";
import { smoothSkinDefinition } from "@/skin/smooth-skin";

/** Gallery order. */
export const EFFECT_CATEGORIES = [
	"Color grading",
	"Looks & styles",
	"Light",
	"Noise & grain",
	"Glitch & retro",
	"Blur & sharpen",
	"Distort",
	"Tile & mirror",
	"Stylize",
	"Keying",
	"Masks",
	"Backgrounds",
	"3D",
] as const;

/** Where the effects that came first belong; everything newer says so itself. */
const CATEGORY_BY_TYPE: Record<string, string> = {
	blur: "Blur & sharpen",
	sharpen: "Blur & sharpen",
	glow: "Stylize",
	"color-adjust": "Color grading",
	"film-grain": "Noise & grain",
	vhs: "Noise & grain",
	pixelate: "Distort",
	mirror: "Distort",
	"rgb-split": "Distort",
	glitch: "Distort",
	shake: "Distort",
	"zoom-pulse": "Distort",
	halftone: "Stylize",
	crt: "Stylize",
	"light-leak": "Stylize",
};

/** Effects from before the grading tools, whose defaults do nothing. */
const LEGACY_NEUTRAL: Record<string, Partial<EffectDefinition>> = {
	"color-adjust": {
		neutral: true,
		sample: { brightness: 10, contrast: 25, saturation: 30, temperature: 15 },
	},
};

const defaultEffects: EffectDefinition[] = [
	blurEffectDefinition,
	...gpuEffectDefinitions,
	...colorEffectDefinitions,
	...filterEffectDefinitions,
	smoothSkinDefinition,
	cameraDefinition,
].map((definition) => ({
	...definition,
	...LEGACY_NEUTRAL[definition.type],
	category: definition.category ?? CATEGORY_BY_TYPE[definition.type] ?? "Looks & styles",
}));

export function registerDefaultEffects(): void {
	for (const definition of defaultEffects) {
		if (effectsRegistry.has(definition.type)) {
			continue;
		}
		effectsRegistry.register({
			key: definition.type,
			definition,
		});
	}
}
