// The names agents use for a clip's own settings.

import type { AnimationPropertyPath } from "@/animation/types";

export const PROPERTIES = {
	x: "transform.positionX",
	y: "transform.positionY",
	rotation: "transform.rotate",
	tilt: "transform.rotateX",
	turn: "transform.rotateY",
	depth: "transform.positionZ",
	opacity: "opacity",
	volumeDb: "volume",
} as const satisfies Record<string, AnimationPropertyPath>;

/** These do nothing until the clip is a 3D layer. */
export const NEEDS_3D: readonly string[] = ["tilt", "turn", "depth"];
