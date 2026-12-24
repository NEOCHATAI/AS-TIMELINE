// Reads a text clip's styling at one moment, with keyframes applied.

import { resolveAnimationPathValueAtTime } from "@/animation/resolve";
import type { ElementAnimations } from "@/animation/types";
import type { ParamValue, ParamValues } from "@/params";

export type StrokePosition = "outside" | "center" | "inside";
export type VerticalAlign = "top" | "middle" | "bottom";

/** Sizes are in ems (1 = the font size). Absent parts are switched off. */
export interface TextStyle {
	fillOpacity: number;
	gradient?: { stops: string[]; angle: number };
	stroke?: { width: number; color: string; position: StrokePosition };
	outerStroke?: { width: number; color: string };
	shadow?: { color: string; opacity: number; dx: number; dy: number; blur: number };
	glow?: { size: number; color: string; strength: number };
	backgroundMode: "block" | "line";
}

export interface ParamReader {
	number(key: string, fallback: number): number;
	string(key: string, fallback: string): string;
	boolean(key: string, fallback: boolean): boolean;
}

export function readParams({
	params,
	animations,
	localTime,
}: {
	params: ParamValues;
	animations?: ElementAnimations;
	localTime: number;
}): ParamReader {
	const time = Math.max(0, localTime);
	const read = <T extends ParamValue>(key: string, fallback: T): ParamValue => {
		const base = typeof params[key] === typeof fallback ? params[key] : fallback;
		return animations?.[key]
			? resolveAnimationPathValueAtTime({ animations, propertyPath: key, localTime: time, fallbackValue: base })
			: base;
	};
	return {
		number: (key, fallback) => read(key, fallback) as number,
		string: (key, fallback) => read(key, fallback) as string,
		boolean: (key, fallback) => read(key, fallback) as boolean,
	};
}

export function readTextStyle(read: ParamReader): TextStyle {
	const style: TextStyle = {
		fillOpacity: read.number("fill.opacity", 100) / 100,
		backgroundMode: read.string("background.mode", "block") === "line" ? "line" : "block",
	};
	if (read.boolean("gradient.enabled", false)) {
		style.gradient = {
			stops: [
				read.string("gradient.from", "#ffffff"),
				...(read.boolean("gradient.middle", false) ? [read.string("gradient.via", "#9aa4b2")] : []),
				read.string("gradient.to", "#5b6472"),
			],
			angle: read.number("gradient.angle", 180),
		};
	}
	const strokeWidth = read.number("stroke.width", 0) / 100;
	if (strokeWidth > 0) {
		const position = read.string("stroke.position", "outside");
		style.stroke = {
			width: strokeWidth,
			color: read.string("stroke.color", "#000000"),
			position: position === "inside" || position === "center" ? position : "outside",
		};
	}
	const outerWidth = read.number("stroke2.width", 0) / 100;
	if (outerWidth > 0) {
		style.outerStroke = { width: outerWidth, color: read.string("stroke2.color", "#ffffff") };
	}
	if (read.boolean("shadow.enabled", false)) {
		const distance = read.number("shadow.distance", 6) / 100;
		const angle = (read.number("shadow.angle", 90) * Math.PI) / 180;
		style.shadow = {
			color: read.string("shadow.color", "#000000"),
			opacity: read.number("shadow.opacity", 60) / 100,
			dx: Math.cos(angle) * distance,
			dy: Math.sin(angle) * distance,
			blur: read.number("shadow.blur", 14) / 100,
		};
	}
	const glow = read.number("glow.size", 0) / 100;
	if (glow > 0) {
		style.glow = {
			size: glow,
			color: read.string("glow.color", "#38bdf8"),
			strength: read.number("glow.strength", 100) / 100,
		};
	}
	return style;
}

/** True when the original one-colour drawing already gives the right picture. */
export function isPlainStyle({ style, hasBackground }: { style: TextStyle; hasBackground: boolean }): boolean {
	return (
		style.fillOpacity === 1 &&
		!style.gradient &&
		!style.stroke &&
		!style.outerStroke &&
		!style.shadow &&
		!style.glow &&
		(style.backgroundMode === "block" || !hasBackground)
	);
}

/** How far, in ems, a style can paint beyond the letters themselves. */
export function styleReach(style: TextStyle): number {
	const outline =
		(style.stroke && style.stroke.position !== "inside" ? style.stroke.width : 0) + (style.outerStroke?.width ?? 0);
	const shadow = style.shadow
		? Math.max(Math.abs(style.shadow.dx), Math.abs(style.shadow.dy)) + style.shadow.blur * 1.5
		: 0;
	return outline + Math.max(shadow, (style.glow?.size ?? 0) * 2.2);
}
