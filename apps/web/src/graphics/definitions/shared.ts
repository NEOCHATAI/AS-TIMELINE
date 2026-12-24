import type { ParamDefinition, ParamValues } from "@/params";
import { applyAlignedStroke } from "../stroke";
import type { GraphicRenderContext } from "../types";

export type GraphicStrokeAlign = "inside" | "center" | "outside";

export const STROKE_ALIGN_PARAM: ParamDefinition<"strokeAlign"> = {
	key: "strokeAlign",
	label: "Stroke align",
	type: "select",
	default: "center",
	group: "stroke",
	options: [
		{ value: "inside", label: "Inside" },
		{ value: "center", label: "Center" },
		{ value: "outside", label: "Outside" },
	],
};

type Context = GraphicRenderContext["ctx"];

export const numberOf = ({ params, key, fallback }: { params: ParamValues; key: string; fallback: number }): number => {
	const value = Number(params[key] ?? fallback);
	return Number.isFinite(value) ? value : fallback;
};

export const colorOf = ({ params, key, fallback }: { params: ParamValues; key: string; fallback: string }): string =>
	typeof params[key] === "string" ? params[key] : fallback;

/** Colour settings every shape shares. The gradient runs from the fill to the second colour. */
export function fillParams({ color = "#ffffff", second = "#6366f1" }: { color?: string; second?: string } = {}): ParamDefinition[] {
	return [
		{ key: "fill", label: "Fill", type: "color", default: color },
		...gradientParams({ second }),
	];
}

export function gradientParams({ second = "#6366f1" }: { second?: string } = {}): ParamDefinition[] {
	return [
		{ key: "fillEnabled", label: "Filled", type: "boolean", default: true, keyframable: false },
		{ key: "gradient", label: "Gradient", type: "boolean", default: false, keyframable: false },
		{ key: "fill2", label: "Gradient to", type: "color", default: second, dependencies: [{ param: "gradient", equals: true }] },
		{
			key: "gradientAngle",
			label: "Gradient angle",
			type: "number",
			default: 90,
			min: -360,
			max: 360,
			step: 1,
			dependencies: [{ param: "gradient", equals: true }],
		},
	];
}

export function strokeParams({ width = 0, color = "#000000", align = "center" }: { width?: number; color?: string; align?: GraphicStrokeAlign } = {}): ParamDefinition[] {
	return [
		{ key: "stroke", label: "Color", type: "color", default: color, group: "stroke" },
		{ key: "strokeWidth", label: "Width", type: "number", default: width, min: 0, max: 64, step: 0.5, shortLabel: "W", group: "stroke" },
		{ ...STROKE_ALIGN_PARAM, default: align } as ParamDefinition,
	];
}

/** The fill to paint with: a colour, or a gradient across the shape (0 degrees points up). */
export function fillStyle({ ctx, params, width, height, fallback = "#ffffff" }: { ctx: Context; params: ParamValues; width: number; height: number; fallback?: string }): string | CanvasGradient {
	const from = colorOf({ params, key: "fill", fallback });
	if (params.gradient !== true) return from;
	const angle = ((numberOf({ params, key: "gradientAngle", fallback: 90 }) - 90) * Math.PI) / 180;
	const cos = Math.cos(angle);
	const sin = Math.sin(angle);
	const reach = (Math.abs(cos) * width + Math.abs(sin) * height) / 2;
	const gradient = ctx.createLinearGradient(width / 2 - cos * reach, height / 2 - sin * reach, width / 2 + cos * reach, height / 2 + sin * reach);
	gradient.addColorStop(0, from);
	gradient.addColorStop(1, colorOf({ params, key: "fill2", fallback: "#6366f1" }));
	return gradient;
}

/** Room to leave inside the frame for a centred or outside stroke. */
export function strokeInset(params: ParamValues): number {
	const width = Math.max(0, numberOf({ params, key: "strokeWidth", fallback: 0 }));
	if (params.strokeAlign === "inside") return 0;
	return params.strokeAlign === "outside" ? width : width / 2;
}

export function paintShape({ ctx, params, path, width, height, fallback }: { ctx: Context; params: ParamValues; path: Path2D; width: number; height: number; fallback?: string }): void {
	if (params.fillEnabled !== false) {
		ctx.fillStyle = fillStyle({ ctx, params, width, height, fallback });
		ctx.fill(path);
	}
	const strokeWidth = Math.max(0, numberOf({ params, key: "strokeWidth", fallback: 0 }));
	if (strokeWidth > 0) {
		const align = params.strokeAlign;
		applyAlignedStroke({
			ctx,
			path,
			strokeWidth,
			strokeAlign: align === "inside" || align === "outside" ? align : "center",
			strokeColor: colorOf({ params, key: "stroke", fallback: "#000000" }),
		});
	}
}

/** Corner radius from a 0-100 setting: 100 is fully round. */
export function cornerRadius({ percent, width, height }: { percent: number; width: number; height: number }): number {
	return (Math.min(width, height) / 2) * Math.min(1, Math.max(0, percent / 100));
}
