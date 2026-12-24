// The one call the renderer makes for a visual clip with motion presets.

import { buildGaussianBlurPasses, intensityToSigma } from "@/effects/definitions/blur";
import type { EffectPass } from "@/effects/types";
import type { ParamValues } from "@/params";
import type { Transform } from "@/rendering";
import { hasMotion, moveTransform, resolveMotion } from "./resolve-motion";

export function blurPasses({
	blur,
	width,
	height,
}: {
	blur: number;
	width: number;
	height: number;
}): EffectPass[] {
	return buildGaussianBlurPasses({
		sigmaX: intensityToSigma({ intensity: blur, resolution: width, reference: 1920 }),
		sigmaY: intensityToSigma({ intensity: blur, resolution: height, reference: 1080 }),
	});
}

/**
 * Adds a clip's motion presets to its resolved state (transform, opacity, blur).
 * Returns the same object when the clip has none.
 */
export function applyMotion<
	T extends { transform: Transform; opacity: number; effectPasses: EffectPass[][] },
>({
	state,
	params,
	localTime,
	duration,
	canvas,
	source,
}: {
	state: T;
	params: ParamValues | undefined;
	/** Ticks since the clip started. */
	localTime: number;
	duration: number;
	canvas: { width: number; height: number };
	/** The size of the picture being placed, before it is fitted to the canvas. */
	source: { width: number; height: number };
}): T {
	if (!params || !hasMotion({ params })) return state;
	const motion = resolveMotion({ params, localTime, duration });
	const contain = Math.min(canvas.width / source.width, canvas.height / source.height);
	const passes = motion.blur > 0.5 ? blurPasses({ blur: motion.blur, ...canvas }) : [];
	return {
		...state,
		transform: moveTransform({
			transform: state.transform,
			motion,
			canvas,
			size: {
				width: source.width * contain * state.transform.scaleX,
				height: source.height * contain * state.transform.scaleY,
			},
		}),
		opacity: state.opacity * Math.min(1, Math.max(0, motion.opacity)),
		effectPasses: passes.length > 0 ? [...state.effectPasses, passes] : state.effectPasses,
	};
}
