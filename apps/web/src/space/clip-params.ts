// The 3D settings of a clip.

import type { ParamDefinition } from "@/params";

export const IS_3D_KEY = "transform.threeD";

const only3D = [{ param: IS_3D_KEY, equals: true }];

/** Sit next to position, scale and rotation on every visual clip. */
export const spaceParams: ParamDefinition[] = [
	{ key: IS_3D_KEY, label: "3D layer", type: "boolean", default: false, keyframable: false },
	{ key: "transform.rotateX", label: "Tilt", type: "number", default: 0, min: -3600, max: 3600, step: 1, dependencies: only3D },
	{ key: "transform.rotateY", label: "Turn", type: "number", default: 0, min: -3600, max: 3600, step: 1, dependencies: only3D },
	{ key: "transform.positionZ", label: "Depth", type: "number", default: 0, min: -100_000, max: 100_000, step: 10, dependencies: only3D },
];

export const SPACE_PARAM_KEYS = spaceParams.map(({ key }) => key);
