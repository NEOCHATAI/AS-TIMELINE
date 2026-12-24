// Puts titles inside the safe area of another canvas: as large as they were,
// broken into more lines where they have to be, and smaller only when a single
// word would not fit or it would become a wall of text.

import type { Size } from "@/follow/place";
import type { TextElement } from "@/timeline";
import { DEFAULTS } from "@/timeline/defaults";
import { middleOf, type Rect } from "./geometry";
import { adjustSetting, tidy } from "./settings";
import type { SafeArea } from "./shapes";

/** How a title lies around its position at scale 1, in canvas pixels. */
export type MeasureTitle = (args: { element: TextElement; canvasHeight: number }) => Rect;

/** More of the height than this, and the title gets smaller. */
const TALLEST = 0.4;
const SMALLER = [1, 0.92, 0.85, 0.78, 0.7, 0.62, 0.55, 0.48, 0.42];

/**
 * The size of a title follows the height of the canvas. This gives it numbers
 * that make it look on the new canvas exactly as it did on the old one.
 */
export function keepLook({ element, from, to }: { element: TextElement; from: Size; to: Size }): TextElement {
	return scaleText({ element, font: from.height / to.height, other: 1 });
}

/** `font` for the size of the letters, `other` for what is set in pixels. The padding of a box goes with the letters. */
function scaleText({ element, font, other }: { element: TextElement; font: number; other: number }): TextElement {
	const change = (settings: TextElement, path: string, times: number, fallback: number): TextElement => ({ ...settings, ...adjustSetting({ settings, path, fallback, times }) });
	const { background, element: usual } = DEFAULTS.text;
	let next = change(element, "fontSize", font, numberOf(usual, "fontSize", 15));
	for (const path of ["letterSpacing", "textBox.width"]) if (isSet(element, path)) next = change(next, path, other, 0);
	if (element.params["background.enabled"] !== true) return next;
	next = change(next, "background.offsetX", other, background.offsetX);
	next = change(next, "background.offsetY", other, background.offsetY);
	next = change(next, "background.paddingX", other / font, background.paddingX);
	return change(next, "background.paddingY", other / font, background.paddingY);
}

const isSet = ({ params, animations }: TextElement, path: string) => typeof params[path] === "number" || animations?.[path] !== undefined;

export const numberOf = ({ params }: Pick<TextElement, "params">, path: string, fallback: number): number => {
	const value = params[path];
	return typeof value === "number" ? value : fallback;
};

export interface TitleRoom {
	/** The size it had on the old canvas, in its pixels: how much the title is enlarged by its own scale setting. */
	scale: { x: number; y: number };
	to: Size;
	safe: SafeArea;
	/** New canvas pixels per old one for something laid over the picture. */
	usual: number;
	measure: MeasureTitle;
}

/** How much smaller a title has to be than usual, 0..1. `element` has the look for the new canvas already. */
export function shrinkFor({ element, room }: { element: TextElement; room: TitleRoom }): number {
	const { to } = room;
	const words = String(element.params.content ?? "").split(/\s+/).filter(Boolean);
	if (words.length === 0) return 1;
	const isBent = Math.abs(numberOf(element, "curve", 0)) >= 0.5;
	const widest = room.measure({
		canvasHeight: to.height,
		element: isBent ? element : { ...element, params: { ...element.params, content: words.join("\n"), "textBox.width": 0 } },
	}).width;
	const width = safeWidth(room);
	const forWords = Math.min(1, width / Math.max(1, widest * room.usual * room.scale.x));
	const fits = SMALLER.find((smaller) => {
		if (smaller > forWords) return false;
		const fitted = wrapFor({ element, room, shrink: smaller });
		return room.measure({ element: fitted, canvasHeight: to.height }).height * room.scale.y <= to.height * TALLEST;
	});
	return fits ?? Math.min(forWords, SMALLER[SMALLER.length - 1]);
}

const safeWidth = ({ to, safe }: TitleRoom) => to.width * (1 - safe.side * 2);

/** The title at its new size, in as many lines as it needs. */
export function wrapFor({ element, room, shrink }: { element: TextElement; room: TitleRoom; shrink: number }): TextElement {
	const sized = scaleText({ element, font: room.usual * shrink, other: room.usual * shrink });
	const width = safeWidth(room) / room.scale.x;
	const { width: now } = room.measure({ element: sized, canvasHeight: room.to.height });
	if (now <= width || Math.abs(numberOf(element, "curve", 0)) >= 0.5) return sized;
	// The measured width has the padding of its box in it; the setting doesn't.
	const bare = room.measure({ element: { ...sized, params: { ...sized.params, "background.enabled": false } }, canvasHeight: room.to.height }).width;
	const { "textBox.width": _, ...animations } = sized.animations ?? {};
	return { ...sized, animations: sized.animations && animations, params: { ...sized.params, "textBox.width": Math.floor(width - (now - bare)) } };
}

/** The nearest place inside the safe area, as the middle of the title. */
export function keepSafe({ rect, to, safe }: { rect: Rect; to: Size; safe: SafeArea }): { x: number; y: number } {
	const { x, y } = middleOf(rect);
	const inside = (at: number, size: number, low: number, high: number) => (size >= high - low ? (low + high) / 2 : Math.min(high - size / 2, Math.max(low + size / 2, at)));
	return {
		x: tidy(inside(x, rect.width, to.width * (safe.side - 0.5), to.width * (0.5 - safe.side))),
		y: tidy(inside(y, rect.height, to.height * (safe.top - 0.5), to.height * (0.5 - safe.bottom))),
	};
}
