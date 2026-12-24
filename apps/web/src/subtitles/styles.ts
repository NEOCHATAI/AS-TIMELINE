// Caption styles: a text look plus size, place, line length and word highlighting.

import type { ParamValues } from "@/params";
import { applyTextLook, getTextLook, type TextLook } from "@/text/looks";
import { FONT_SIZE_SCALE_REFERENCE } from "@/text/typography";
import { safeArea } from "@/titles/layout";

export type CaptionPlace = "top" | "middle" | "bottom";

export interface CaptionStyle {
	id: string;
	name: string;
	/** Percent of the canvas's short side. */
	size: number;
	maxChars: number;
	/** Average letter width over the font size, for how many fit on a narrow canvas. */
	letter: number;
	maxLines: number;
	place: CaptionPlace;
	look: Pick<TextLook, "params" | "tracking">;
	/** Highlighting and animation. */
	motion?: ParamValues;
}

const look = (id: string, more: ParamValues = {}, tracking?: number): CaptionStyle["look"] => {
	const base = getTextLook(id);
	return { tracking: tracking ?? base?.tracking, params: { ...base?.params, ...more } };
};
const word = (karaoke: string, color: string, boxColor?: string): ParamValues => ({ karaoke, "karaoke.color": color, ...(boxColor ? { "karaoke.boxColor": boxColor } : {}) });

export const CAPTION_STYLES: readonly CaptionStyle[] = [
	{ id: "clean", name: "Clean", size: 5, maxChars: 38, letter: 0.5, maxLines: 2, place: "bottom", look: look("clean") },
	{ id: "box", name: "Box", size: 4.6, maxChars: 38, letter: 0.5, maxLines: 2, place: "bottom", look: look("glass", { "background.cornerRadius": 14 }) },
	{ id: "labels", name: "Labels", size: 5.4, maxChars: 26, letter: 0.52, maxLines: 2, place: "bottom", look: look("white-label") },
	{ id: "bold-pop", name: "Bold pop", size: 8.4, maxChars: 16, letter: 0.72, maxLines: 2, place: "bottom", look: look("outline", { allCaps: true, fontWeight: "900" }), motion: { ...word("pop", "#ffe14a"), animateIn: "pop", "animateIn.unit": "all", "animateIn.duration": 0.25 } },
	{ id: "karaoke", name: "Karaoke", size: 7.2, maxChars: 22, letter: 0.58, maxLines: 2, place: "bottom", look: look("outline"), motion: word("color", "#ffd60a") },
	{ id: "karaoke-box", name: "Word box", size: 7, maxChars: 22, letter: 0.6, maxLines: 2, place: "bottom", look: look("clean", { fontFamily: "Poppins", fontWeight: "800" }), motion: word("box", "#ffffff", "#7c3aed") },
	{ id: "karaoke-fill", name: "Sing along", size: 7, maxChars: 24, letter: 0.58, maxLines: 2, place: "bottom", look: look("outline", { color: "#cfd5df", "stroke.width": 6 }), motion: word("fill", "#38e1ff") },
	{ id: "reveal", name: "As spoken", size: 7.4, maxChars: 20, letter: 0.62, maxLines: 2, place: "bottom", look: look("bold"), motion: word("reveal", "#ffffff") },
	{ id: "one-word", name: "One word", size: 13, maxChars: 9, letter: 0.46, maxLines: 1, place: "middle", look: look("poster", { "stroke.width": 5, "stroke.color": "#0b0d12" }), motion: { animateIn: "pop", "animateIn.unit": "all", "animateIn.duration": 0.2 } },
	{ id: "neon", name: "Neon", size: 7.4, maxChars: 22, letter: 0.46, maxLines: 2, place: "bottom", look: look("neon-pink"), motion: word("color", "#7ce7ff") },
	{ id: "gaming", name: "Gaming", size: 7.2, maxChars: 20, letter: 0.68, maxLines: 2, place: "bottom", look: look("gaming"), motion: word("pop", "#ffd84d") },
	{ id: "comic", name: "Comic", size: 9, maxChars: 18, letter: 0.48, maxLines: 2, place: "bottom", look: look("comic"), motion: { animateIn: "pop", "animateIn.unit": "all", "animateIn.duration": 0.22 } },
	{ id: "marker", name: "Marker", size: 6.4, maxChars: 24, letter: 0.56, maxLines: 2, place: "bottom", look: look("highlighter") },
	{ id: "cinema", name: "Cinema", size: 4.8, maxChars: 42, letter: 0.5, maxLines: 2, place: "bottom", look: look("elegant", { fontStyle: "normal", color: "#f7e9a8" }) },
	{ id: "typed", name: "Typed", size: 5, maxChars: 34, letter: 0.6, maxLines: 2, place: "bottom", look: look("typewriter", {}), motion: word("reveal", "#f4efe2") },
];

export const getCaptionStyle = (id: string): CaptionStyle | undefined => CAPTION_STYLES.find((style) => style.id === id);

const WIDTH = 0.86;

/** The style's line length, or less where the canvas is too narrow for it. */
export function fittingChars({ style, canvas, scale, maxChars }: { style: CaptionStyle; canvas: { width: number; height: number }; scale: number; maxChars: number }): number {
	const letter = (Math.min(canvas.width, canvas.height) * style.size * scale * style.letter) / 100;
	return Math.max(4, Math.min(maxChars, Math.floor((canvas.width * WIDTH) / letter)));
}

const NO_MOTION: ParamValues = {
	karaoke: "none",
	animateIn: "none",
	"animateIn.duration": 0,
	"animateIn.unit": "auto",
	animateOut: "none",
	animateLoop: "none",
};

export function captionPlacement({ place, canvas }: { place: CaptionPlace; canvas: { width: number; height: number } }): ParamValues {
	const safe = safeArea(canvas);
	const y = place === "top" ? safe.top - canvas.height / 2 : place === "bottom" ? canvas.height / 2 - safe.bottom : 0;
	return {
		// Grows away from the edge, so one and two lines sit on the same spot.
		verticalAlign: place,
		textAlign: "center",
		"transform.positionX": 0,
		"transform.positionY": Math.round(y),
		"textBox.width": Math.round(canvas.width * WIDTH),
	};
}

/** The style's settings on top of a caption's own; words and their times stay. */
export function captionStyleParams({
	params,
	style,
	canvas,
	place = style.place,
	scale = 1,
}: {
	params: ParamValues;
	style: CaptionStyle;
	canvas: { width: number; height: number };
	place?: CaptionPlace;
	/** 1 is the style's own size. */
	scale?: number;
}): ParamValues {
	const pixels = (Math.min(canvas.width, canvas.height) * style.size * scale) / 100;
	const fontSize = Math.round(((pixels * FONT_SIZE_SCALE_REFERENCE) / canvas.height) * 100) / 100;
	return {
		...applyTextLook({ params: { ...params, fontSize }, look: style.look, canvasHeight: canvas.height }),
		...NO_MOTION,
		...style.motion,
		...captionPlacement({ place, canvas }),
		lineHeight: 1.18,
		"caption.style": style.id,
	};
}
