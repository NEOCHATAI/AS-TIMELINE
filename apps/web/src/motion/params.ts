// The settings behind motion presets, stored on the clip like any other setting.

import type { ParamDefinition } from "@/params";
import { EDGE_MOTIONS, LOOP_MOTIONS } from "./presets";

const NONE = { value: "none", label: "None" };
const edgeOptions = [NONE, ...EDGE_MOTIONS.map(({ id, name }) => ({ value: id, label: name }))];
const loopOptions = [NONE, ...LOOP_MOTIONS.map(({ id, name }) => ({ value: id, label: name }))];

const edgeParams = (phase: "in" | "out", label: string): ParamDefinition[] => [
	{ key: `motion.${phase}`, label, type: "select", default: "none", keyframable: false, options: edgeOptions },
	{
		key: `motion.${phase}.duration`,
		label: `${label} seconds (0 = auto)`,
		type: "number",
		default: 0,
		min: 0,
		max: 10,
		step: 0.05,
		keyframable: false,
	},
	{
		key: `motion.${phase}.intensity`,
		label: `${label} amount`,
		type: "number",
		default: 100,
		min: 0,
		max: 300,
		step: 5,
		keyframable: false,
	},
];

/** For every visual clip: add these to `visualElementParams`. */
export const motionParams: ParamDefinition[] = [
	...edgeParams("in", "Entrance"),
	...edgeParams("out", "Exit"),
	{ key: "motion.loop", label: "Motion", type: "select", default: "none", keyframable: false, options: loopOptions },
	{ key: "motion.loop.speed", label: "Motion speed", type: "number", default: 100, min: 5, max: 500, step: 5, keyframable: false },
	{ key: "motion.loop.intensity", label: "Motion amount", type: "number", default: 100, min: 0, max: 300, step: 5, keyframable: false },
	{ key: "motion.seed", label: "Variation", type: "number", default: 1, min: 1, max: 999, step: 1, keyframable: false },
];

export const MOTION_PARAM_KEYS = motionParams.map((param) => param.key);
