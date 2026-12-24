import type { EaseName } from "@/motion/easing";

export type TextUnit = "char" | "word" | "line" | "all";
export type TextOrder = "forward" | "backward" | "center" | "edges" | "random";

/** How one piece of text differs from its place in the still picture. Lengths are in ems. */
export interface PieceState {
	x: number;
	y: number;
	scaleX: number;
	scaleY: number;
	rotate: number;
	/** Horizontal slant in degrees. */
	skew: number;
	opacity: number;
	blur: number;
	/** 0-1: how much of the accent colour is mixed in. */
	accent: number;
	/** Hue in degrees; replaces the colour when set. */
	hue?: number;
	/** Extra letter spacing. */
	tracking: number;
	/** Red and blue copies this far apart. */
	split: number;
	/** Draws this instead of the piece's own text. */
	replace?: string;
	/** Visible part of the piece's line, 0-1 from its left edge. */
	revealFrom: number;
	revealTo: number;
}

export interface PieceContext {
	/** Eased progress: 0 hidden, 1 in place. Overshooting curves pass 1. */
	p: number;
	/** The same, before easing. Always 0-1. */
	raw: number;
	/** Seconds since the phase began. */
	seconds: number;
	index: number;
	count: number;
	intensity: number;
	/** The same number every time for this piece: 0-1. */
	random(salt?: number): number;
	/** -1..1 */
	signed(salt?: number): number;
	text: string;
}

export interface TextEdgePreset {
	id: string;
	name: string;
	category: "Basic" | "Reveal" | "Energetic" | "Cinematic" | "Digital";
	unit: TextUnit;
	order?: TextOrder;
	ease: EaseName;
	/** Seconds one piece takes. */
	each: number;
	/** Seconds between one piece starting and the next. */
	gap: number;
	/** Hides whatever is outside the line, for text rising from behind an edge. */
	clip?: boolean;
	/** How far pieces travel in ems, so the drawing area can be sized. */
	reach?: number;
	/** What the background box does while the text arrives. */
	background?: "fade" | "wipe" | "still";
	/** A solid bar per line in the accent colour. */
	bar?(progress: number): { from: number; to: number; over: boolean } | null;
	/** Draws a typing cursor after the last visible piece. */
	caret?: boolean;
	at(context: PieceContext): Partial<PieceState>;
}

export interface TextLoopContext {
	/** Already scaled by speed. */
	seconds: number;
	index: number;
	count: number;
	/** 0-1 across the whole text. */
	across: number;
	/** Delay per piece, scaled by the spread setting (1 = designed). */
	spread: number;
	intensity: number;
	seed: number;
	random(salt?: number): number;
}

export interface TextLoopPreset {
	id: string;
	name: string;
	unit: TextUnit;
	reach?: number;
	at(context: TextLoopContext): Partial<PieceState>;
}

export const RESTING: Readonly<PieceState> = Object.freeze({
	x: 0,
	y: 0,
	scaleX: 1,
	scaleY: 1,
	rotate: 0,
	skew: 0,
	opacity: 1,
	blur: 0,
	accent: 0,
	tracking: 0,
	split: 0,
	revealFrom: 0,
	revealTo: 1,
});
