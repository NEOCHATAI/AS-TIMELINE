// Ready-made text styles. A look replaces the whole style, so switching from one to
// another never leaves bits of the first behind. Size, place and words stay.

import type { ParamValues } from "@/params";
import { FONT_SIZE_SCALE_REFERENCE } from "./typography";
import { textFillParams, textShadowParams, textStrokeParams } from "./style-params";

export interface TextLook {
	id: string;
	name: string;
	/** Sample shown in the gallery. */
	sample?: string;
	/** Letter spacing as a percentage of the font size. */
	tracking?: number;
	params: ParamValues;
}

/** Everything a look may change, at its neutral value. */
export const PLAIN_LOOK: Readonly<ParamValues> = Object.freeze({
	...Object.fromEntries([...textFillParams, ...textStrokeParams, ...textShadowParams].map(({ key, default: value }) => [key, value])),
	color: "#ffffff",
	fontStyle: "normal",
	fontWeight: "bold",
	allCaps: false,
	"background.enabled": false,
	"background.color": "#000000",
	"background.mode": "block",
	"background.cornerRadius": 0,
	"background.paddingX": 30,
	"background.paddingY": 42,
	"background.offsetX": 0,
	"background.offsetY": 0,
});

const shadow = (more: ParamValues = {}): ParamValues => ({ "shadow.enabled": true, "shadow.opacity": 50, "shadow.distance": 3, "shadow.blur": 16, ...more });
const box = ({ color, x = 40, y = 24, radius = 0, perLine = false }: { color: string; x?: number; y?: number; radius?: number; perLine?: boolean }): ParamValues => ({
	"background.enabled": true,
	"background.color": color,
	"background.paddingX": x,
	"background.paddingY": y,
	"background.cornerRadius": radius,
	"background.mode": perLine ? "line" : "block",
});
const gradient = (from: string, to: string, more: ParamValues = {}): ParamValues => ({ "gradient.enabled": true, "gradient.from": from, "gradient.to": to, ...more });
const glow = (color: string, more: ParamValues = {}): ParamValues => ({ "glow.color": color, "glow.size": 34, "glow.strength": 110, ...more });

export const TEXT_LOOKS: readonly TextLook[] = [
	{ id: "clean", name: "Clean", params: { fontFamily: "Inter", fontWeight: "600", ...shadow() } },
	{ id: "bold", name: "Bold", params: { fontFamily: "Montserrat", fontWeight: "900", ...shadow({ "shadow.opacity": 45 }) } },
	{ id: "outline", name: "Outline", params: { fontFamily: "Montserrat", fontWeight: "800", "stroke.width": 7, "stroke.color": "#0b0d12" } },
	{ id: "yellow-pop", name: "Yellow pop", params: { fontFamily: "Montserrat", fontWeight: "900", allCaps: true, color: "#ffe14a", "stroke.width": 8, "stroke.color": "#0b0d12", ...shadow({ "shadow.opacity": 60, "shadow.distance": 5, "shadow.blur": 3 }) } },
	{ id: "sticker", name: "Sticker", params: { fontFamily: "Poppins", fontWeight: "800", color: "#ff4d6d", "stroke.width": 9, "stroke.color": "#ffffff", ...shadow({ "shadow.opacity": 35, "shadow.distance": 5 }) } },
	{ id: "double-outline", name: "Double outline", params: { fontFamily: "Anton", fontWeight: "normal", allCaps: true, "stroke.width": 4, "stroke.color": "#10131b", "stroke2.width": 4, "stroke2.color": "#38e1ff" } },
	{ id: "hollow", name: "Hollow", params: { fontFamily: "Anton", fontWeight: "normal", allCaps: true, "fill.opacity": 0, "stroke.width": 2.4, "stroke.color": "#ffffff" } },
	{ id: "poster", name: "Poster", params: { fontFamily: "Anton", fontWeight: "normal", allCaps: true, ...shadow({ "shadow.opacity": 40 }) } },
	{ id: "retro", name: "Retro shadow", tracking: 3, params: { fontFamily: "Bebas Neue", fontWeight: "normal", allCaps: true, color: "#ffe8c7", ...shadow({ "shadow.color": "#e4572e", "shadow.opacity": 100, "shadow.distance": 7, "shadow.angle": 135, "shadow.blur": 0 }) } },
	{ id: "gold", name: "Gold", params: { fontFamily: "Playfair Display", fontWeight: "800", ...gradient("#fff3c4", "#c98a1b", { "gradient.middle": true, "gradient.via": "#f2c14e" }), ...shadow() } },
	{ id: "chrome", name: "Chrome", params: { fontFamily: "Archivo Black", fontWeight: "normal", allCaps: true, ...gradient("#ffffff", "#f1f5f9", { "gradient.middle": true, "gradient.via": "#64748b" }), "stroke.width": 1.4, "stroke.color": "#1e293b" } },
	{ id: "sunset", name: "Sunset", params: { fontFamily: "Poppins", fontWeight: "800", ...gradient("#ffd166", "#ef476f", { "gradient.angle": 90 }), ...shadow({ "shadow.opacity": 30 }) } },
	{ id: "ocean", name: "Ocean", params: { fontFamily: "Poppins", fontWeight: "800", ...gradient("#5eead4", "#3b82f6", { "gradient.angle": 90 }), ...shadow({ "shadow.opacity": 30 }) } },
	{ id: "neon-pink", name: "Neon pink", tracking: 7, params: { fontFamily: "Bebas Neue", fontWeight: "normal", color: "#ffe9f6", "stroke.width": 0.8, "stroke.color": "#ff8ac8", ...glow("#ff2d95") } },
	{ id: "neon-blue", name: "Neon blue", tracking: 7, params: { fontFamily: "Bebas Neue", fontWeight: "normal", color: "#e6fbff", "stroke.width": 0.8, "stroke.color": "#7ce7ff", ...glow("#19b5ff") } },
	{ id: "soft-glow", name: "Soft glow", params: { fontFamily: "Inter", fontWeight: "500", ...glow("#ffffff", { "glow.size": 50, "glow.strength": 60 }) } },
	{ id: "white-label", name: "White label", params: { fontFamily: "Inter", fontWeight: "bold", color: "#0b0d12", ...box({ color: "#ffffff", radius: 22, perLine: true }) } },
	{ id: "black-label", name: "Black label", params: { fontFamily: "Inter", fontWeight: "bold", ...box({ color: "#0b0d12", radius: 22, perLine: true }) } },
	{ id: "highlighter", name: "Highlighter", params: { fontFamily: "Poppins", fontWeight: "bold", color: "#0b0d12", ...box({ color: "#ffe14a", x: 24, y: 8, perLine: true }) } },
	{ id: "pill", name: "Pill", params: { fontFamily: "Poppins", fontWeight: "600", ...box({ color: "#5b3df5", x: 60, y: 34, radius: 100 }) } },
	{ id: "glass", name: "Smoked glass", params: { fontFamily: "Inter", fontWeight: "600", ...box({ color: "rgba(12,16,24,0.62)", x: 48, y: 30, radius: 24 }) } },
	{ id: "typewriter", name: "Typewriter", params: { fontFamily: "Space Mono", fontWeight: "normal", color: "#f4efe2", ...shadow() } },
	{ id: "elegant", name: "Elegant", params: { fontFamily: "Playfair Display", fontWeight: "500", fontStyle: "italic", color: "#fbf6ea", ...shadow() } },
	{ id: "handwritten", name: "Handwritten", params: { fontFamily: "Caveat", fontWeight: "bold", ...shadow() } },
	{ id: "comic", name: "Comic", tracking: 3, params: { fontFamily: "Bangers", fontWeight: "normal", color: "#ffd21f", "stroke.width": 5, "stroke.color": "#111318", "stroke2.width": 3, "stroke2.color": "#ffffff" } },
	{ id: "gaming", name: "Gaming", params: { fontFamily: "Russo One", fontWeight: "normal", allCaps: true, ...gradient("#ffffff", "#a5f3fc"), "stroke.width": 4, "stroke.color": "#1b0b3b", ...glow("#8b5cf6", { "glow.size": 26, "glow.strength": 90 }) } },
];

export const getTextLook = (id: string): TextLook | undefined => TEXT_LOOKS.find((look) => look.id === id);

/** A text's settings with the look on; size, words, place and animation untouched. */
export function applyTextLook({ params, look, canvasHeight }: { params: ParamValues; look: Pick<TextLook, "params" | "tracking">; canvasHeight: number }): ParamValues {
	const fontPixels = (Number(params.fontSize) || 15) * (canvasHeight / FONT_SIZE_SCALE_REFERENCE);
	return {
		...params,
		...PLAIN_LOOK,
		...look.params,
		letterSpacing: Math.round(((look.tracking ?? 0) / 100) * fontPixels * 10) / 10,
	};
}
