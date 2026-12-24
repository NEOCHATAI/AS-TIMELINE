import type { ParamDefinition, ParamValues } from "@/params";
import type { GraphicDefinition } from "../types";
import { colorOf, cornerRadius, fillParams, fillStyle, numberOf } from "./shared";

const FROM_CLIP = "render.progress";

const progressParams: ParamDefinition[] = [
	{ key: "progress", label: "Progress", type: "number", default: 60, min: 0, max: 100, step: 1, unit: "percent" },
	{
		key: "run",
		label: "Follow the clip",
		type: "select",
		default: "off",
		keyframable: false,
		options: [
			{ value: "off", label: "Off" },
			{ value: "fill", label: "Fill up" },
			{ value: "empty", label: "Run out" },
		],
	},
	{ key: "track", label: "Track", type: "color", default: "#33415c" },
	{ key: "trackEnabled", label: "Show track", type: "boolean", default: true, keyframable: false },
];

/** Turns "follow the clip" into a plain number for this moment. */
function followClip({ params, seconds, duration }: { params: ParamValues; seconds: number; duration: number }): ParamValues {
	if (params.run !== "fill" && params.run !== "empty") return params;
	const passed = duration > 0 ? Math.min(1, Math.max(0, seconds / duration)) : 0;
	return { ...params, [FROM_CLIP]: params.run === "fill" ? passed * 100 : (1 - passed) * 100 };
}

const amountOf = (params: ParamValues) =>
	Math.min(1, Math.max(0, numberOf({ params, key: FROM_CLIP, fallback: numberOf({ params, key: "progress", fallback: 60 }) }) / 100));

export const progressBarGraphicDefinition: GraphicDefinition = {
	id: "progress-bar",
	name: "Progress bar",
	keywords: ["progress", "bar", "loading", "timer", "meter", "health"],
	responsive: true,
	defaultScale: { x: 1.2, y: 0.08 },
	params: [
		...fillParams({ color: "#38bdf8", second: "#a855f7" }).filter(({ key }) => key !== "fillEnabled"),
		...progressParams,
		{ key: "cornerRadius", label: "Corner radius", type: "number", default: 100, min: 0, max: 100, step: 1, shortLabel: "R" },
		{ key: "padding", label: "Padding", type: "number", default: 0, min: 0, max: 40, step: 0.5 },
	],
	prepare: followClip,
	render({ ctx, params, width, height }) {
		const percent = numberOf({ params, key: "cornerRadius", fallback: 100 });
		if (params.trackEnabled !== false) {
			ctx.fillStyle = colorOf({ params, key: "track", fallback: "#33415c" });
			ctx.beginPath();
			ctx.roundRect(0, 0, width, height, cornerRadius({ percent, width, height }));
			ctx.fill();
		}
		const pad = Math.min(numberOf({ params, key: "padding", fallback: 0 }), height / 2 - 0.5, width / 2 - 0.5);
		const full = width - pad * 2;
		const inner = height - pad * 2;
		const amount = amountOf(params);
		if (amount <= 0 || full <= 0 || inner <= 0) return;
		// Clipping to the full rounded bar keeps the left end round even when nearly empty.
		ctx.save();
		ctx.beginPath();
		ctx.roundRect(pad, pad, full, inner, cornerRadius({ percent, width: full, height: inner }));
		ctx.clip();
		ctx.fillStyle = fillStyle({ ctx, params, width, height, fallback: "#38bdf8" });
		ctx.beginPath();
		ctx.roundRect(pad, pad, full * amount, inner, cornerRadius({ percent, width: full * amount, height: inner }));
		ctx.fill();
		ctx.restore();
	},
};

export const ringGraphicDefinition: GraphicDefinition = {
	id: "ring",
	name: "Ring",
	keywords: ["ring", "circle", "donut", "arc", "countdown", "timer", "progress"],
	responsive: true,
	params: [
		...fillParams().filter(({ key }) => key !== "fillEnabled"),
		{ key: "thickness", label: "Thickness", type: "number", default: 40, min: 0.5, max: 256, step: 0.5, shortLabel: "T" },
		{ ...progressParams[0], label: "Length", default: 100 } as ParamDefinition,
		progressParams[1],
		progressParams[2],
		{ ...progressParams[3], default: false } as ParamDefinition,
		{ key: "startAngle", label: "Start angle", type: "number", default: 0, min: -360, max: 360, step: 1 },
		{ key: "roundEnds", label: "Round ends", type: "boolean", default: true, keyframable: false },
	],
	prepare: followClip,
	render({ ctx, params, width, height }) {
		const thickness = Math.min(numberOf({ params, key: "thickness", fallback: 40 }), Math.min(width, height) / 2);
		const radiusX = Math.max(0.1, (width - thickness) / 2);
		const radiusY = Math.max(0.1, (height - thickness) / 2);
		const start = ((numberOf({ params, key: "startAngle", fallback: 0 }) - 90) * Math.PI) / 180;
		ctx.lineWidth = thickness;
		if (params.trackEnabled === true) {
			ctx.strokeStyle = colorOf({ params, key: "track", fallback: "#33415c" });
			ctx.beginPath();
			ctx.ellipse(width / 2, height / 2, radiusX, radiusY, 0, 0, Math.PI * 2);
			ctx.stroke();
		}
		const amount = amountOf({ progress: 100, ...params });
		if (amount <= 0) return;
		ctx.strokeStyle = fillStyle({ ctx, params, width, height });
		ctx.lineCap = amount < 1 && params.roundEnds !== false ? "round" : "butt";
		ctx.beginPath();
		ctx.ellipse(width / 2, height / 2, radiusX, radiusY, 0, start, start + Math.PI * 2 * amount);
		ctx.stroke();
	},
};
