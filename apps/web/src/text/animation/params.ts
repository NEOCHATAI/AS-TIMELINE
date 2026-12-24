// Settings for text animation and word highlighting, stored on the clip.

import { EASE_OPTIONS } from "@/motion/easing";
import type { ParamDefinition } from "@/params";
import { TEXT_EDGE_PRESETS, TEXT_LOOP_PRESETS } from "./presets";

const NONE = { value: "none", label: "None" };
const AUTO = { value: "auto", label: "Preset's own" };
const edgeOptions = [NONE, ...TEXT_EDGE_PRESETS.map(({ id, name }) => ({ value: id, label: name }))];
const loopOptions = [NONE, ...TEXT_LOOP_PRESETS.map(({ id, name }) => ({ value: id, label: name }))];
const unitOptions = [
	AUTO,
	{ value: "char", label: "Letters" },
	{ value: "word", label: "Words" },
	{ value: "line", label: "Lines" },
	{ value: "all", label: "Whole text" },
];
const orderOptions = [
	AUTO,
	{ value: "forward", label: "First to last" },
	{ value: "backward", label: "Last to first" },
	{ value: "center", label: "From the middle" },
	{ value: "edges", label: "From the edges" },
	{ value: "random", label: "Random" },
];

const choice = ({ key, label, options, value }: { key: string; label: string; options: Array<{ value: string; label: string }>; value: string }): ParamDefinition => ({
	key,
	label,
	type: "select",
	default: value,
	keyframable: false,
	options,
});

const amount = ({ key, label, value, min = 0, max, step }: { key: string; label: string; value: number; min?: number; max: number; step: number }): ParamDefinition => ({
	key,
	label,
	type: "number",
	default: value,
	min,
	max,
	step,
	keyframable: false,
});

const edgeParams = (phase: "animateIn" | "animateOut", label: string): ParamDefinition[] => [
	choice({ key: phase, label, options: edgeOptions, value: "none" }),
	amount({ key: `${phase}.duration`, label: `${label} seconds (0 = auto)`, value: 0, max: 20, step: 0.05 }),
	amount({ key: `${phase}.stagger`, label: `${label} stagger`, value: 100, max: 400, step: 5 }),
	amount({ key: `${phase}.intensity`, label: `${label} intensity`, value: 100, max: 300, step: 5 }),
	choice({ key: `${phase}.unit`, label: `${label} by`, options: unitOptions, value: "auto" }),
	choice({ key: `${phase}.order`, label: `${label} order`, options: orderOptions, value: "auto" }),
	choice({ key: `${phase}.ease`, label: `${label} easing`, options: [AUTO, ...EASE_OPTIONS], value: "auto" }),
];

export const textAnimationParams: ParamDefinition[] = [
	...edgeParams("animateIn", "Animate in"),
	...edgeParams("animateOut", "Animate out"),
	choice({ key: "animateLoop", label: "Loop", options: loopOptions, value: "none" }),
	amount({ key: "animateLoop.speed", label: "Loop speed", value: 100, min: 5, max: 500, step: 5 }),
	amount({ key: "animateLoop.stagger", label: "Loop stagger", value: 100, max: 400, step: 5 }),
	amount({ key: "animateLoop.intensity", label: "Loop intensity", value: 100, max: 300, step: 5 }),
	choice({ key: "animateLoop.unit", label: "Loop by", options: unitOptions, value: "auto" }),
	{ key: "animate.color", label: "Accent color", type: "color", default: "#ffd60a", keyframable: false },
	amount({ key: "animate.seed", label: "Variation", value: 1, min: 1, max: 999, step: 1 }),
	choice({
		key: "karaoke",
		label: "Word highlight",
		value: "none",
		options: [
			NONE,
			{ value: "color", label: "Colour" },
			{ value: "fill", label: "Fill as spoken" },
			{ value: "box", label: "Box" },
			{ value: "pop", label: "Pop" },
			{ value: "reveal", label: "Appear as spoken" },
		],
	}),
	{ key: "karaoke.color", label: "Spoken word color", type: "color", default: "#ffd60a", keyframable: false },
	{ key: "karaoke.boxColor", label: "Spoken word box", type: "color", default: "#7c3aed", keyframable: false },
	{ key: "karaoke.timing", label: "Word timing", type: "text", default: "", keyframable: false },
];

export const TEXT_ANIMATE_IN_PARAM_KEYS = textAnimationParams.filter(({ key }) => key.startsWith("animateIn")).map(({ key }) => key);
export const TEXT_ANIMATE_OUT_PARAM_KEYS = textAnimationParams.filter(({ key }) => key.startsWith("animateOut")).map(({ key }) => key);
export const TEXT_ANIMATE_LOOP_PARAM_KEYS = textAnimationParams.filter(({ key }) => key.startsWith("animateLoop")).map(({ key }) => key);
/** Everything except the raw word timing, which isn't for editing by hand. */
export const TEXT_ANIMATION_PARAM_KEYS = textAnimationParams.map(({ key }) => key).filter((key) => key !== "karaoke.timing");
