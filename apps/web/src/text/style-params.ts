// Settings for text styling. Sizes are a percentage of the font size, so a style
// looks the same on any canvas. Every default leaves the text as it was.

import type { ParamDefinition } from "@/params";

const when = (param: string) => [{ param, equals: true }];

export const FONT_WEIGHT_OPTIONS = [
	{ value: "100", label: "Thin" },
	{ value: "200", label: "Extra light" },
	{ value: "300", label: "Light" },
	{ value: "normal", label: "Normal" },
	{ value: "500", label: "Medium" },
	{ value: "600", label: "Semibold" },
	{ value: "bold", label: "Bold" },
	{ value: "800", label: "Extra bold" },
	{ value: "900", label: "Black" },
];

const percent = ({
	key,
	label,
	value = 0,
	min = 0,
	max = 100,
	step = 1,
	dependencies,
}: {
	key: string;
	label: string;
	value?: number;
	min?: number;
	max?: number;
	step?: number;
	dependencies?: ParamDefinition["dependencies"];
}): ParamDefinition => ({ key, label, type: "number", default: value, min, max, step, dependencies });

const color = ({
	key,
	label,
	value,
	dependencies,
}: {
	key: string;
	label: string;
	value: string;
	dependencies?: ParamDefinition["dependencies"];
}): ParamDefinition => ({ key, label, type: "color", default: value, dependencies });

export const textLayoutParams: ParamDefinition[] = [
	{ key: "allCaps", label: "All caps", type: "boolean", default: false, keyframable: false },
	{ key: "textBox.width", label: "Box width in pixels (0 = none)", type: "number", default: 0, min: 0, max: 20_000, step: 1 },
	{
		key: "verticalAlign",
		label: "Vertical align",
		type: "select",
		default: "middle",
		keyframable: false,
		options: [
			{ value: "top", label: "Top" },
			{ value: "middle", label: "Middle" },
			{ value: "bottom", label: "Bottom" },
		],
	},
	{ key: "curve", label: "Curve in degrees", type: "number", default: 0, min: -360, max: 360, step: 1 },
];

export const textFillParams: ParamDefinition[] = [
	percent({ key: "fill.opacity", label: "Fill opacity", value: 100 }),
	{ key: "gradient.enabled", label: "Gradient", type: "boolean", default: false, keyframable: false },
	color({ key: "gradient.from", label: "Gradient from", value: "#ffffff", dependencies: when("gradient.enabled") }),
	{
		key: "gradient.middle",
		label: "Middle colour",
		type: "boolean",
		default: false,
		keyframable: false,
		dependencies: when("gradient.enabled"),
	},
	color({
		key: "gradient.via",
		label: "Gradient middle",
		value: "#9aa4b2",
		dependencies: [...when("gradient.enabled"), ...when("gradient.middle")],
	}),
	color({ key: "gradient.to", label: "Gradient to", value: "#5b6472", dependencies: when("gradient.enabled") }),
	percent({ key: "gradient.angle", label: "Gradient angle", value: 180, min: -360, max: 360, dependencies: when("gradient.enabled") }),
];

export const textStrokeParams: ParamDefinition[] = [
	percent({ key: "stroke.width", label: "Stroke width", max: 60, step: 0.5 }),
	color({ key: "stroke.color", label: "Stroke color", value: "#000000" }),
	{
		key: "stroke.position",
		label: "Stroke position",
		type: "select",
		default: "outside",
		keyframable: false,
		options: [
			{ value: "outside", label: "Outside" },
			{ value: "center", label: "Center" },
			{ value: "inside", label: "Inside" },
		],
	},
	percent({ key: "stroke2.width", label: "Second stroke width", max: 60, step: 0.5 }),
	color({ key: "stroke2.color", label: "Second stroke color", value: "#ffffff" }),
];

export const textShadowParams: ParamDefinition[] = [
	{ key: "shadow.enabled", label: "Shadow", type: "boolean", default: false, keyframable: false },
	color({ key: "shadow.color", label: "Shadow color", value: "#000000", dependencies: when("shadow.enabled") }),
	percent({ key: "shadow.opacity", label: "Shadow opacity", value: 60, dependencies: when("shadow.enabled") }),
	percent({ key: "shadow.distance", label: "Shadow distance", value: 6, step: 0.5, dependencies: when("shadow.enabled") }),
	percent({ key: "shadow.angle", label: "Shadow angle", value: 90, min: -360, max: 360, dependencies: when("shadow.enabled") }),
	percent({ key: "shadow.blur", label: "Shadow blur", value: 14, step: 0.5, dependencies: when("shadow.enabled") }),
	percent({ key: "glow.size", label: "Glow size", step: 1 }),
	color({ key: "glow.color", label: "Glow color", value: "#38bdf8" }),
	percent({ key: "glow.strength", label: "Glow strength", value: 100, max: 200 }),
];

export const textBackgroundParams: ParamDefinition[] = [
	{
		key: "background.mode",
		label: "Background shape",
		type: "select",
		default: "block",
		keyframable: false,
		options: [
			{ value: "block", label: "One box" },
			{ value: "line", label: "Box per line" },
		],
		dependencies: when("background.enabled"),
	},
];

/** Everything here is new to a text clip and off (or neutral) by default. */
export const textStyleParams: ParamDefinition[] = [
	...textLayoutParams,
	...textFillParams,
	...textStrokeParams,
	...textShadowParams,
	...textBackgroundParams,
];

export const TEXT_LAYOUT_PARAM_KEYS = textLayoutParams.map(({ key }) => key);
export const TEXT_FILL_PARAM_KEYS = textFillParams.map(({ key }) => key);
export const TEXT_STROKE_PARAM_KEYS = textStrokeParams.map(({ key }) => key);
export const TEXT_SHADOW_PARAM_KEYS = textShadowParams.map(({ key }) => key);
export const TEXT_STYLE_PARAM_KEYS = textStyleParams.map(({ key }) => key);
