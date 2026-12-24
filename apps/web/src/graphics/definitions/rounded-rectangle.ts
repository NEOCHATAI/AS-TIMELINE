import type { GraphicDefinition } from "../types";
import { cornerRadius, fillParams, numberOf, paintShape, strokeInset, strokeParams } from "./shared";

export const roundedRectangleGraphicDefinition: GraphicDefinition = {
	id: "rounded-rectangle",
	name: "Rounded rectangle",
	keywords: ["rounded", "rectangle", "panel", "card", "pill", "button", "bar", "lower third"],
	responsive: true,
	defaultScale: { x: 0.9, y: 0.4 },
	params: [
		...fillParams(),
		{ key: "cornerRadius", label: "Corner radius", type: "number", default: 35, min: 0, max: 100, step: 1, shortLabel: "R" },
		...strokeParams({ align: "inside" }),
	],
	render({ ctx, params, width, height }) {
		const inset = strokeInset(params);
		const w = Math.max(0.5, width - inset * 2);
		const h = Math.max(0.5, height - inset * 2);
		const path = new Path2D();
		path.roundRect(inset, inset, w, h, cornerRadius({ percent: numberOf({ params, key: "cornerRadius", fallback: 35 }), width: w, height: h }));
		paintShape({ ctx, params, path, width, height });
	},
};

/** A box pushed over to one side, as in sports and news graphics. */
export const slantedBoxGraphicDefinition: GraphicDefinition = {
	id: "slanted-box",
	name: "Slanted box",
	keywords: ["slant", "parallelogram", "skew", "sport", "news", "banner"],
	responsive: true,
	defaultScale: { x: 0.9, y: 0.3 },
	params: [
		...fillParams(),
		{ key: "slant", label: "Slant", type: "number", default: 35, min: -200, max: 200, step: 1, shortLabel: "S" },
		{ key: "slantEnds", label: "Slanted ends", type: "select", default: "both", keyframable: false, options: [
			{ value: "both", label: "Both" },
			{ value: "left", label: "Left" },
			{ value: "right", label: "Right" },
		] },
		...strokeParams({ align: "inside" }),
	],
	render({ ctx, params, width, height }) {
		const shift = Math.max(-width, Math.min(width, (numberOf({ params, key: "slant", fallback: 35 }) / 100) * height));
		const left = params.slantEnds === "right" ? 0 : shift;
		const right = params.slantEnds === "left" ? 0 : shift;
		const path = new Path2D();
		path.moveTo(Math.max(0, left), 0);
		path.lineTo(width + Math.min(0, right), 0);
		path.lineTo(width - Math.max(0, right), height);
		path.lineTo(Math.max(0, -left), height);
		path.closePath();
		paintShape({ ctx, params, path, width, height });
	},
};
