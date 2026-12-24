import type { ParamDefinition, ParamValues } from "@/params";
import type { GraphicDefinition, GraphicRenderContext } from "../types";
import { fillParams, fillStyle, numberOf } from "./shared";

const capParam: ParamDefinition = {
	key: "cap",
	label: "Ends",
	type: "select",
	default: "round",
	keyframable: false,
	options: [
		{ value: "round", label: "Round" },
		{ value: "butt", label: "Flat" },
	],
};

const lineParams = ({ thickness = 6 }: { thickness?: number } = {}): ParamDefinition[] => [
	...fillParams().filter(({ key }) => key !== "fillEnabled"),
	{ key: "thickness", label: "Thickness", type: "number", default: thickness, min: 0.5, max: 200, step: 0.5, shortLabel: "T" },
	{ key: "draw", label: "Drawn", type: "number", default: 100, min: 0, max: 100, step: 1, unit: "percent" },
	capParam,
];

/** Sets the pen up and draws the part of the path that "Drawn" allows. */
function strokePath({
	ctx,
	params,
	path,
	length,
	width,
	height,
	dash,
}: Omit<GraphicRenderContext, "params"> & { params: ParamValues; path: Path2D; length: number; dash?: number[] }): boolean {
	const drawn = Math.min(1, Math.max(0, numberOf({ params, key: "draw", fallback: 100 }) / 100));
	if (drawn <= 0) return false;
	ctx.strokeStyle = fillStyle({ ctx, params, width, height });
	ctx.lineWidth = Math.max(0.5, numberOf({ params, key: "thickness", fallback: 6 }));
	ctx.lineCap = params.cap === "butt" ? "butt" : "round";
	ctx.lineJoin = "round";
	if (drawn < 1) ctx.setLineDash([length * drawn, length * 2]);
	else if (dash) ctx.setLineDash(dash);
	ctx.stroke(path);
	ctx.setLineDash([]);
	return true;
}

export const lineGraphicDefinition: GraphicDefinition = {
	id: "line",
	name: "Line",
	keywords: ["line", "divider", "rule", "separator", "dash"],
	responsive: true,
	defaultScale: { x: 1.2, y: 0.06 },
	params: [
		...lineParams(),
		{ key: "dash", label: "Dashes", type: "number", default: 0, min: 0, max: 100, step: 1 },
	],
	render({ ctx, params, width, height }) {
		const thickness = numberOf({ params, key: "thickness", fallback: 6 });
		const inset = params.cap === "butt" ? 0 : Math.min(width, thickness) / 2;
		const path = new Path2D();
		path.moveTo(inset, height / 2);
		path.lineTo(Math.max(inset + 0.01, width - inset), height / 2);
		const dash = numberOf({ params, key: "dash", fallback: 0 });
		strokePath({ ctx, params, path, length: width, width, height, dash: dash > 0 ? [dash, dash + thickness] : undefined });
	},
};

export const arrowGraphicDefinition: GraphicDefinition = {
	id: "arrow",
	name: "Arrow",
	keywords: ["arrow", "pointer", "direction", "callout"],
	responsive: true,
	defaultScale: { x: 0.7, y: 0.35 },
	params: [
		...lineParams({ thickness: 14 }),
		{ key: "head", label: "Head size", type: "number", default: 60, min: 5, max: 200, step: 1, shortLabel: "H" },
		{ key: "bend", label: "Bend", type: "number", default: 0, min: -100, max: 100, step: 1, shortLabel: "B" },
	],
	render({ ctx, params, width, height }) {
		const thickness = numberOf({ params, key: "thickness", fallback: 14 });
		const inset = thickness / 2 + 1;
		const middle = height / 2;
		const bend = (numberOf({ params, key: "bend", fallback: 0 }) / 100) * (height - inset * 2);
		const startY = middle + bend / 2;
		const control = { x: width / 2, y: middle - bend };
		const tip = { x: width - inset, y: startY };
		const shaft = new Path2D();
		shaft.moveTo(inset, startY);
		shaft.quadraticCurveTo(control.x, control.y, tip.x, tip.y);
		const length = Math.hypot(width, bend) * 1.15;
		if (!strokePath({ ctx, params, path: shaft, length, width, height })) return;
		if (numberOf({ params, key: "draw", fallback: 100 }) < 85) return;
		const head = Math.min(numberOf({ params, key: "head", fallback: 60 }), width * 0.6);
		const angle = Math.atan2(tip.y - control.y, tip.x - control.x);
		const barbs = new Path2D();
		for (const side of [-1, 1]) {
			const at = angle + Math.PI + side * 0.62;
			barbs.moveTo(tip.x, tip.y);
			barbs.lineTo(tip.x + Math.cos(at) * head, tip.y + Math.sin(at) * head);
		}
		ctx.stroke(barbs);
	},
};

/** A hand-drawn underline: a loose wave that thins out at its end. */
export const squiggleGraphicDefinition: GraphicDefinition = {
	id: "squiggle",
	name: "Squiggle",
	keywords: ["squiggle", "underline", "scribble", "wave", "marker", "hand drawn"],
	responsive: true,
	defaultScale: { x: 0.9, y: 0.12 },
	params: [
		...lineParams({ thickness: 9 }),
		{ key: "waves", label: "Waves", type: "number", default: 5, min: 1, max: 30, step: 0.5, shortLabel: "N" },
	],
	render({ ctx, params, width, height }) {
		const thickness = numberOf({ params, key: "thickness", fallback: 9 });
		const waves = numberOf({ params, key: "waves", fallback: 5 });
		const inset = thickness / 2 + 1;
		const reach = Math.max(0, height / 2 - inset);
		const path = new Path2D();
		let length = 0;
		let previous = { x: inset, y: height / 2 };
		path.moveTo(previous.x, previous.y);
		for (let step = 1; step <= 160; step++) {
			const p = step / 160;
			const point = {
				x: inset + (width - inset * 2) * p,
				y: height / 2 + Math.sin(p * waves * Math.PI * 2) * reach * (1 - p * 0.45) * Math.min(1, p * 6),
			};
			path.lineTo(point.x, point.y);
			length += Math.hypot(point.x - previous.x, point.y - previous.y);
			previous = point;
		}
		strokePath({ ctx, params, path, length, width, height });
	},
};
