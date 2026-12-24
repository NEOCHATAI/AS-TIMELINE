import type { GraphicDefinition } from "../types";
import { cornerRadius, fillParams, fillStyle, numberOf, paintShape, strokeInset, strokeParams } from "./shared";

export const speechBubbleGraphicDefinition: GraphicDefinition = {
	id: "speech-bubble",
	name: "Speech bubble",
	keywords: ["speech", "bubble", "chat", "message", "talk", "comment", "callout"],
	responsive: true,
	defaultScale: { x: 0.8, y: 0.55 },
	params: [
		...fillParams(),
		{ key: "cornerRadius", label: "Corner radius", type: "number", default: 40, min: 0, max: 100, step: 1, shortLabel: "R" },
		{ key: "tail", label: "Tail position", type: "number", default: 22, min: 0, max: 100, step: 1, unit: "percent" },
		{ key: "tailSize", label: "Tail size", type: "number", default: 18, min: 0, max: 45, step: 1, unit: "percent" },
		...strokeParams({ align: "inside" }),
	],
	render({ ctx, params, width, height }) {
		const inset = strokeInset(params);
		const tail = height * (numberOf({ params, key: "tailSize", fallback: 18 }) / 100);
		const left = inset;
		const top = inset;
		const right = width - inset;
		const bottom = Math.max(top + 1, height - inset - tail);
		const radius = cornerRadius({ percent: numberOf({ params, key: "cornerRadius", fallback: 40 }), width: right - left, height: bottom - top });
		const room = Math.max(0, right - left - radius * 2);
		const base = Math.min(room, tail * 1.15);
		const at = left + radius + (room - base) * (numberOf({ params, key: "tail", fallback: 22 }) / 100);
		const leansLeft = at + base / 2 < width / 2;
		const path = new Path2D();
		path.moveTo(left + radius, top);
		path.arcTo(right, top, right, bottom, radius);
		path.arcTo(right, bottom, left, bottom, radius);
		path.lineTo(at + base, bottom);
		path.quadraticCurveTo(at + base * (leansLeft ? 0.45 : 1), bottom + tail * 0.55, at + base * (leansLeft ? -0.12 : 1.12), bottom + tail);
		path.quadraticCurveTo(at + base * (leansLeft ? 0 : 0.55), bottom + tail * 0.55, at, bottom);
		path.arcTo(left, bottom, left, top, radius);
		path.arcTo(left, top, right, top, radius);
		path.closePath();
		paintShape({ ctx, params, path, width, height });
	},
};

export const burstGraphicDefinition: GraphicDefinition = {
	id: "burst",
	name: "Burst badge",
	keywords: ["burst", "badge", "sale", "starburst", "seal", "sticker"],
	responsive: true,
	params: [
		...fillParams({ color: "#facc15" }),
		{ key: "points", label: "Points", type: "number", default: 18, min: 6, max: 60, step: 1, shortLabel: "P" },
		{ key: "depth", label: "Depth", type: "number", default: 14, min: 1, max: 60, step: 1, shortLabel: "D" },
		{ key: "soft", label: "Soft points", type: "boolean", default: false, keyframable: false },
		...strokeParams({ align: "inside" }),
	],
	render({ ctx, params, width, height }) {
		const points = Math.round(numberOf({ params, key: "points", fallback: 18 }));
		const depth = numberOf({ params, key: "depth", fallback: 14 }) / 100;
		const inset = strokeInset(params);
		const radiusX = width / 2 - inset;
		const radiusY = height / 2 - inset;
		const path = new Path2D();
		const steps = params.soft === true ? points * 16 : points * 2;
		for (let index = 0; index < steps; index++) {
			const turn = index / steps;
			const reach = params.soft === true ? 1 - depth * (0.5 - 0.5 * Math.cos(turn * points * Math.PI * 2)) : index % 2 === 0 ? 1 : 1 - depth;
			const angle = turn * Math.PI * 2 - Math.PI / 2;
			path.lineTo(width / 2 + Math.cos(angle) * radiusX * reach, height / 2 + Math.sin(angle) * radiusY * reach);
		}
		path.closePath();
		paintShape({ ctx, params, path, width, height });
	},
};

export const heartGraphicDefinition: GraphicDefinition = {
	id: "heart",
	name: "Heart",
	keywords: ["heart", "love", "like", "valentine"],
	params: [...fillParams({ color: "#f43f5e", second: "#fb923c" }), ...strokeParams({ align: "inside" })],
	render({ ctx, params, width, height }) {
		const inset = strokeInset(params);
		const x = (value: number) => inset + value * (width - inset * 2);
		const y = (value: number) => inset + value * (height - inset * 2);
		const path = new Path2D();
		path.moveTo(x(0.5), y(0.96));
		path.bezierCurveTo(x(0.36), y(0.82), x(0), y(0.62), x(0), y(0.32));
		path.bezierCurveTo(x(0), y(0.14), x(0.13), y(0.04), x(0.27), y(0.04));
		path.bezierCurveTo(x(0.37), y(0.04), x(0.46), y(0.1), x(0.5), y(0.2));
		path.bezierCurveTo(x(0.54), y(0.1), x(0.63), y(0.04), x(0.73), y(0.04));
		path.bezierCurveTo(x(0.87), y(0.04), x(1), y(0.14), x(1), y(0.32));
		path.bezierCurveTo(x(1), y(0.62), x(0.64), y(0.82), x(0.5), y(0.96));
		path.closePath();
		paintShape({ ctx, params, path, width, height });
	},
};

const markParams = ({ color, thickness }: { color: string; thickness: number }) => [
	...fillParams({ color }).filter(({ key }) => key !== "fillEnabled"),
	{ key: "thickness", label: "Thickness", type: "number" as const, default: thickness, min: 1, max: 200, step: 1, shortLabel: "T" },
];

export const checkGraphicDefinition: GraphicDefinition = {
	id: "check",
	name: "Check mark",
	keywords: ["check", "tick", "done", "yes", "correct"],
	responsive: true,
	params: markParams({ color: "#22c55e", thickness: 64 }),
	render({ ctx, params, width, height }) {
		const thickness = numberOf({ params, key: "thickness", fallback: 64 });
		const inset = thickness / 2;
		ctx.lineWidth = thickness;
		ctx.lineCap = "round";
		ctx.lineJoin = "round";
		ctx.strokeStyle = fillStyle({ ctx, params, width, height });
		ctx.beginPath();
		ctx.moveTo(inset, height * 0.55);
		ctx.lineTo(width * 0.37, Math.max(height * 0.55, height * 0.88 - inset));
		ctx.lineTo(width - inset, height * 0.14 + inset);
		ctx.stroke();
	},
};

export const crossGraphicDefinition: GraphicDefinition = {
	id: "cross",
	name: "Cross mark",
	keywords: ["cross", "x", "no", "wrong", "close", "plus"],
	responsive: true,
	params: markParams({ color: "#ef4444", thickness: 64 }),
	render({ ctx, params, width, height }) {
		const thickness = numberOf({ params, key: "thickness", fallback: 64 });
		const inset = thickness / 2 + Math.min(width, height) * 0.06;
		ctx.lineWidth = thickness;
		ctx.lineCap = "round";
		ctx.strokeStyle = fillStyle({ ctx, params, width, height });
		ctx.beginPath();
		ctx.moveTo(inset, inset);
		ctx.lineTo(width - inset, height - inset);
		ctx.moveTo(width - inset, inset);
		ctx.lineTo(inset, height - inset);
		ctx.stroke();
	},
};

/** Four corner brackets, like a camera's viewfinder. */
export const cornersGraphicDefinition: GraphicDefinition = {
	id: "corners",
	name: "Corner frame",
	keywords: ["corner", "frame", "viewfinder", "bracket", "focus", "camera"],
	responsive: true,
	defaultScale: { x: 1.4, y: 0.8 },
	params: [
		...fillParams().filter(({ key }) => key !== "fillEnabled"),
		{ key: "thickness", label: "Thickness", type: "number", default: 5, min: 0.5, max: 80, step: 0.5, shortLabel: "T" },
		{ key: "arm", label: "Corner length", type: "number", default: 22, min: 1, max: 50, step: 1, unit: "percent" },
	],
	render({ ctx, params, width, height }) {
		const thickness = numberOf({ params, key: "thickness", fallback: 5 });
		const arm = Math.min(width, height) * (numberOf({ params, key: "arm", fallback: 22 }) / 100);
		const inset = thickness / 2;
		ctx.lineWidth = thickness;
		ctx.lineJoin = "miter";
		ctx.strokeStyle = fillStyle({ ctx, params, width, height });
		ctx.beginPath();
		for (const [x, y, sx, sy] of [
			[inset, inset, 1, 1],
			[width - inset, inset, -1, 1],
			[width - inset, height - inset, -1, -1],
			[inset, height - inset, 1, -1],
		]) {
			ctx.moveTo(x + sx * arm, y);
			ctx.lineTo(x, y);
			ctx.lineTo(x, y + sy * arm);
		}
		ctx.stroke();
	},
};

export const bellGraphicDefinition: GraphicDefinition = {
	id: "bell",
	name: "Bell",
	keywords: ["bell", "notification", "alert", "subscribe", "reminder"],
	params: [...fillParams({ color: "#ffffff" }), ...strokeParams({ align: "inside" })],
	render({ ctx, params, width, height }) {
		const x = (value: number) => value * width;
		const y = (value: number) => value * height;
		const path = new Path2D();
		path.moveTo(x(0.5), y(0.05));
		path.bezierCurveTo(x(0.55), y(0.05), x(0.58), y(0.09), x(0.58), y(0.13));
		path.bezierCurveTo(x(0.74), y(0.17), x(0.81), y(0.3), x(0.81), y(0.46));
		path.bezierCurveTo(x(0.81), y(0.62), x(0.84), y(0.67), x(0.91), y(0.74));
		path.bezierCurveTo(x(0.94), y(0.77), x(0.92), y(0.81), x(0.88), y(0.81));
		path.lineTo(x(0.12), y(0.81));
		path.bezierCurveTo(x(0.08), y(0.81), x(0.06), y(0.77), x(0.09), y(0.74));
		path.bezierCurveTo(x(0.16), y(0.67), x(0.19), y(0.62), x(0.19), y(0.46));
		path.bezierCurveTo(x(0.19), y(0.3), x(0.26), y(0.17), x(0.42), y(0.13));
		path.bezierCurveTo(x(0.42), y(0.09), x(0.45), y(0.05), x(0.5), y(0.05));
		path.closePath();
		path.moveTo(x(0.62), y(0.86));
		path.bezierCurveTo(x(0.62), y(0.93), x(0.57), y(0.97), x(0.5), y(0.97));
		path.bezierCurveTo(x(0.43), y(0.97), x(0.38), y(0.93), x(0.38), y(0.86));
		path.closePath();
		paintShape({ ctx, params, path, width, height });
	},
};
