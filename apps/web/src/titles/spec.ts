// The language title templates are written in. Lengths are in "u": 1% of the
// canvas's short side, so a design keeps its look from 16:9 to 9:16.

import type { ParamValues } from "@/params";
import type { TextFontWeight } from "@/text/primitives";
import { GRAPHIC_UNITS } from "@/graphics/types";

export type Anchor =
	| "top-left"
	| "top"
	| "top-right"
	| "left"
	| "center"
	| "right"
	| "bottom-left"
	| "bottom"
	| "bottom-right";

export interface Timing {
	/** Seconds after the title starts (or after its stack does). */
	delay?: number;
	/** Seconds before the title ends at which this leaves. */
	early?: number;
	/** Seconds on screen, instead of staying until the end. */
	hold?: number;
}

export interface TextItem extends Timing {
	kind: "text";
	/** Shown in the timeline. */
	name: string;
	text: string;
	/** Font size in u. */
	size: number;
	font: string;
	weight?: TextFontWeight;
	color?: string;
	caps?: boolean;
	italic?: boolean;
	/** Letter spacing in hundredths of the font size. */
	tracking?: number;
	/** Line height as a multiple of the font size. */
	leading?: number;
	align?: "left" | "center" | "right";
	/** Widest it may get, in u. It always stays inside the safe area. */
	max?: number;
	/** What happens when it doesn't fit: more lines (the default), smaller letters, or nothing (for text that rolls by). */
	fit?: "wrap" | "shrink" | "free";
	/** A box that hugs the text, also after editing. Padding in hundredths of the font size, from the capitals. */
	box?: { color: string; x: number; y: number; radius?: number; perLine?: boolean };
	/** Any other text setting: animation, gradient, stroke, shadow, motion. */
	look?: ParamValues;
}

export interface ShapeItem extends Timing {
	kind: "shape";
	name: string;
	shape: string;
	/** In u, or "fill" for all the room its stack or the canvas gives it. */
	width: number | "fill";
	height: number | "fill";
	look?: ParamValues;
}

export interface StackItem extends Timing {
	kind: "stack";
	direction: "column" | "row";
	/** Between children, in u. */
	gap?: number;
	align?: "start" | "center" | "end";
	/** Around the children, in u: horizontal, vertical. */
	pad?: [number, number];
	/** Drawn at the back, stretched over the stack and its padding. */
	behind?: ShapeItem[];
	/** A row that doesn't fit becomes a column. */
	folds?: boolean;
	children: Item[];
}

/** Room that makes no clip. */
export interface SpaceItem {
	kind: "space";
	width: number;
	height: number;
}

export type Item = TextItem | ShapeItem | StackItem | SpaceItem;

export interface Layer {
	at: Anchor;
	/** Nudge in u. */
	offset?: [number, number];
	/** Ignores the safe area: 0,0 is the canvas's own edge. */
	bleed?: boolean;
	/** Widest it may get, as a fraction of the canvas. */
	widest?: number;
	item: Item;
}

export type TitleCategory =
	| "Openers"
	| "Lower thirds"
	| "Social"
	| "Quotes"
	| "Chapters"
	| "Gaming"
	| "News"
	| "Minimal"
	| "Countdown"
	| "End cards"
	| "Credits";

export interface TitleTemplate {
	id: string;
	name: string;
	category: TitleCategory;
	keywords?: string[];
	seconds: number;
	/** The moment that shows the design best; the middle unless given. */
	poster?: number;
	/** Has its own full background rather than sitting on a video. */
	solid?: boolean;
	/** Back to front. */
	layers: Layer[];
	/** Used instead on canvases taller than they are wide. */
	tall?: Layer[];
}

type Given<T, K extends keyof T> = Omit<T, "kind" | K> & Partial<Pick<T, K>>;

export const text = ({ name = "Text", ...rest }: Given<TextItem, "name">): TextItem => ({ kind: "text", name, ...rest });
export const shape = ({ name = "Shape", ...rest }: Given<ShapeItem, "name">): ShapeItem => ({ kind: "shape", name, ...rest });
export const column = (rest: Omit<StackItem, "kind" | "direction">): StackItem => ({ kind: "stack", direction: "column", ...rest });
export const row = (rest: Omit<StackItem, "kind" | "direction">): StackItem => ({ kind: "stack", direction: "row", ...rest });

export const space = ({ width = 0, height = 0 }: { width?: number; height?: number }): SpaceItem => ({ kind: "space", width, height });

/** u to the units shape settings such as stroke width and thickness are in. */
export const shapeUnits = (u: number): number => Math.round(((u * GRAPHIC_UNITS) / 100) * 100) / 100;

/** Shorthand for the animation settings of a text. */
export function animate({
	enter,
	leave = enter,
	loop,
	seconds,
	accent,
	unit,
	order,
	stagger,
}: {
	enter?: string;
	leave?: string;
	loop?: string;
	seconds?: number;
	accent?: string;
	unit?: "char" | "word" | "line" | "all";
	order?: string;
	stagger?: number;
}): ParamValues {
	return {
		...(enter ? { animateIn: enter } : {}),
		...(leave ? { animateOut: leave } : {}),
		...(loop ? { animateLoop: loop } : {}),
		...(seconds ? { "animateIn.duration": seconds } : {}),
		...(accent ? { "animate.color": accent } : {}),
		...(unit ? { "animateIn.unit": unit } : {}),
		...(order ? { "animateIn.order": order } : {}),
		...(stagger !== undefined ? { "animateIn.stagger": stagger } : {}),
	};
}

/** Shorthand for the motion settings of a shape or a whole text. */
export function move({ enter, leave = enter, loop, seconds, amount }: { enter?: string; leave?: string; loop?: string; seconds?: number; amount?: number }): ParamValues {
	return {
		...(enter ? { "motion.in": enter } : {}),
		...(leave ? { "motion.out": leave } : {}),
		...(loop ? { "motion.loop": loop } : {}),
		...(seconds ? { "motion.in.duration": seconds, "motion.out.duration": seconds } : {}),
		...(amount !== undefined ? { "motion.in.intensity": amount, "motion.out.intensity": amount } : {}),
	};
}
