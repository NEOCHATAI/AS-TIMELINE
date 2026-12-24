// Where a clip stands in space at a moment.

import { resolveAnimationPathValueAtTime } from "@/animation";
import type { ElementAnimations } from "@/animation/types";
import type { ParamValues } from "@/params";
import type { ClipSpace } from "./camera";
import { IS_3D_KEY } from "./clip-params";

const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** Null for a flat clip. */
export function resolveClipSpace({
	params,
	animations,
	localTime,
}: {
	params: ParamValues | undefined;
	animations: ElementAnimations | undefined;
	localTime: number;
}): ClipSpace | null {
	if (params?.[IS_3D_KEY] !== true) return null;
	const at = (propertyPath: string) =>
		number(
			resolveAnimationPathValueAtTime({
				animations,
				propertyPath,
				localTime: Math.max(0, localTime),
				fallbackValue: number(params[propertyPath]),
			}),
		);
	return { rotateX: at("transform.rotateX"), rotateY: at("transform.rotateY"), depth: at("transform.positionZ") };
}
