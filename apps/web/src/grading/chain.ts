// What a clip's other colour tools do to a colour, so that automatic grading can
// take them into account. The effect shaders themselves run once, over a picture
// of all colours, and the result is looked up from then on.

import { resolveEffectParamsAtTime } from "@/animation/effect-param-channel";
import type { Effect } from "@/effects/types";
import { fxRenderer } from "@/services/renderer/fx/fx-renderer";
import type { GradableElement } from "./grade-effects";
import type { ColorMap } from "./grade-math";
import { GRADE_ORDER } from "./presets";

/** Colour tools whose result depends on where in the picture a colour is. */
const BY_PLACE = new Set(["vignette-pro", "film-grain-pro"]);
const isColorOnly = ({ type }: Effect) => type.startsWith("lut-") || (GRADE_ORDER.includes(type) && !BY_PLACE.has(type));

const SIZE = 33;

/**
 * The clip's other colour tools, cut up at the places where the named tools are, or would be added:
 * what runs before the first, between the first and second, and so on to what runs after the last.
 */
export function toolsAround({ element, types, localTime }: { element: Pick<GradableElement, "effects" | "animations">; types: readonly string[]; localTime: number }): Effect[][] {
	const effects = (element.effects ?? [])
		.filter((effect) => effect.enabled)
		.map((effect) => ({
			...effect,
			params: resolveEffectParamsAtTime({ effectId: effect.id, params: effect.params, animations: element.animations, localTime }),
		}));
	const places = types.map((type) => {
		const own = effects.findIndex((effect) => effect.type === type);
		const next = effects.findIndex((effect) => !GRADE_ORDER.includes(effect.type) || GRADE_ORDER.indexOf(effect.type) > GRADE_ORDER.indexOf(type));
		return own >= 0 ? own : next >= 0 ? next : effects.length;
	});
	return [...places, effects.length].map((to, i) =>
		effects.slice(i === 0 ? 0 : places[i - 1], to).filter((effect) => isColorOnly(effect) && !types.includes(effect.type)),
	);
}

/** Null when there is nothing to do. */
export function colorMapOf(effects: Effect[]): ColorMap | null {
	if (effects.length === 0) return null;
	const [width, height] = [SIZE * SIZE, SIZE];
	const canvas = new OffscreenCanvas(width, height);
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) return null;
	const picture = context.createImageData(width, height);
	for (let b = 0, at = 0; b < SIZE; b++) {
		for (let g = 0; g < SIZE; g++) {
			for (let r = 0; r < SIZE; r++, at += 4) {
				picture.data[at] = (r / (SIZE - 1)) * 255;
				picture.data[at + 1] = (g / (SIZE - 1)) * 255;
				picture.data[at + 2] = (b / (SIZE - 1)) * 255;
				picture.data[at + 3] = 255;
			}
		}
	}
	context.putImageData(picture, 0, 0);
	const result = fxRenderer.apply({ source: canvas, width, height, effects: effects.map(({ type, params }) => ({ type, params, time: 0 })) });
	context.drawImage(result, 0, 0);
	return cubeMap(context.getImageData(0, 0, width, height).data);
}

function cubeMap(cube: Uint8ClampedArray): ColorMap {
	const last = SIZE - 1;
	return (color) => {
		const [r, g, b] = color.map((value) => Math.min(1, Math.max(0, value)) * last);
		const [r0, g0, b0] = [Math.min(last - 1, Math.floor(r)), Math.min(last - 1, Math.floor(g)), Math.min(last - 1, Math.floor(b))];
		const [fr, fg, fb] = [r - r0, g - g0, b - b0];
		for (let channel = 0; channel < 3; channel++) {
			let sum = 0;
			for (let corner = 0; corner < 8; corner++) {
				const [dr, dg, db] = [corner & 1, (corner >> 1) & 1, corner >> 2];
				const weight = (dr ? fr : 1 - fr) * (dg ? fg : 1 - fg) * (db ? fb : 1 - fb);
				sum += weight * cube[(((b0 + db) * SIZE + g0 + dg) * SIZE + r0 + dr) * 4 + channel];
			}
			color[channel] = sum / 255;
		}
	};
}
