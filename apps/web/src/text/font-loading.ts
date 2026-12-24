// Makes sure the exact weight a text uses is loaded before it is drawn, and picks
// a similar installed font when a Google font can't be reached.

import { isMyFont } from "@/fonts/my-fonts";
import { SYSTEM_FONTS } from "@/fonts/system-fonts";

const FONT_LIST_URL = "/fonts/font-atlas.json";
const GOOGLE_CSS_URL = "https://fonts.googleapis.com/css2";
/** Longest a frame waits for a font; it is drawn again when the font arrives late. */
const WAIT_MS = 2500;
const RETRY_MS = 60_000;

/** Installed on Windows and macOS (or replaced by a near twin there). */
const INSTALLED = new Set([
	...SYSTEM_FONTS,
	"Arial Black",
	"Impact",
	"Trebuchet MS",
	"Tahoma",
	"Palatino",
	"Palatino Linotype",
	"Comic Sans MS",
]);

/** What to use offline, chosen by shape: narrow, heavy, serif, typewriter. */
const LOOKALIKES: Record<string, string[]> = {
	Anton: ["Impact", "Arial Narrow"],
	"Bebas Neue": ["Impact", "Arial Narrow"],
	Oswald: ["Impact", "Arial Narrow"],
	"Barlow Condensed": ["Bahnschrift Condensed", "Avenir Next Condensed", "Arial Narrow"],
	"Roboto Condensed": ["Bahnschrift Condensed", "Avenir Next Condensed", "Arial Narrow"],
	Teko: ["Bahnschrift Condensed", "Avenir Next Condensed", "Impact"],
	"Archivo Black": ["Arial Black"],
	Unbounded: ["Arial Black"],
	Bangers: ["Impact"],
	"Russo One": ["Arial Black"],
	Orbitron: ["Bahnschrift", "Eurostile", "Verdana"],
	"Press Start 2P": ["Consolas", "Menlo", "Courier New"],
	"Space Mono": ["Consolas", "Menlo", "Courier New"],
	"JetBrains Mono": ["Consolas", "Menlo", "Courier New"],
	Inter: ["Segoe UI", "Helvetica Neue"],
	Montserrat: ["Segoe UI", "Avenir Next", "Helvetica Neue"],
	Poppins: ["Segoe UI", "Avenir Next", "Helvetica Neue"],
	Manrope: ["Segoe UI", "Avenir Next", "Helvetica Neue"],
	Sora: ["Segoe UI", "Avenir Next", "Helvetica Neue"],
	"Space Grotesk": ["Segoe UI", "Avenir Next", "Helvetica Neue"],
	Archivo: ["Segoe UI", "Helvetica Neue"],
	Syne: ["Segoe UI", "Avenir Next", "Helvetica Neue"],
	"Playfair Display": ["Georgia"],
	"DM Serif Display": ["Georgia"],
	"Cormorant Garamond": ["Garamond", "Palatino Linotype", "Palatino", "Georgia"],
	Caveat: ["Segoe Print", "Bradley Hand", "Comic Sans MS"],
	"Permanent Marker": ["Segoe Print", "Marker Felt", "Comic Sans MS"],
};

type Face = `${string}|${string}|${"normal" | "italic"}`;
type FaceState = { status: "loading"; ready: Promise<void> } | { status: "ready" } | { status: "missing"; since: number };

const faces = new Map<Face, FaceState>();
const missingFamilies = new Set<string>();
const lateListeners = new Set<() => void>();
let lateArrivals = 0;
let fontList: Promise<Record<string, { s: string[] }>> | null = null;

export function fallbackFamilies({ fontFamily }: { fontFamily: string }): string[] {
	return missingFamilies.has(fontFamily) ? (LOOKALIKES[fontFamily] ?? []) : [];
}

export function weightNumber(weight: string): number {
	if (weight === "bold") return 700;
	const value = Number(weight);
	return Number.isFinite(value) && value > 0 ? value : 400;
}

function loadFontList(): Promise<Record<string, { s: string[] }>> {
	fontList ??= fetch(FONT_LIST_URL)
		.then((response) => (response.ok ? response.json() : { fonts: {} }))
		.then((data: { fonts?: Record<string, { s: string[] }> }) => data.fonts ?? {})
		.catch(() => ({}));
	return fontList;
}

/** The closest style a family has, e.g. "700i"; asking Google for one it lacks fails outright. */
export function closestStyle({ styles, weight, italic }: { styles: readonly string[]; weight: number; italic: boolean }): { weight: number; italic: boolean } {
	const parsed = styles.map((style) => ({ weight: Number.parseInt(style, 10) || 400, italic: style.endsWith("i") }));
	const sameSlant = parsed.filter((style) => style.italic === italic);
	const choices = sameSlant.length > 0 ? sameSlant : parsed;
	if (choices.length === 0) return { weight, italic: false };
	return choices.reduce((best, style) => {
		const gap = Math.abs(style.weight - weight) - Math.abs(best.weight - weight);
		// On a tie heavy text goes heavier and light text lighter, as browsers do.
		return gap < 0 || (gap === 0 && (weight >= 500 ? style.weight > best.weight : style.weight < best.weight)) ? style : best;
	});
}

function requestFace({ family, weight, italic }: { family: string; weight: number; italic: boolean }): Promise<boolean> {
	return (async () => {
		const known = (await loadFontList())[family];
		if (!known) return false;
		const face = closestStyle({ styles: known.s, weight, italic });
		const link = document.createElement("link");
		link.rel = "stylesheet";
		// Naming an axis the family lacks is an error, so italic is only asked for when it exists.
		const axes = face.italic ? `ital,wght@1,${face.weight}` : `wght@${face.weight}`;
		link.href = `${GOOGLE_CSS_URL}?family=${encodeURIComponent(family).replace(/%20/g, "+")}:${axes}&display=swap`;
		const arrived = await new Promise<boolean>((resolve) => {
			link.addEventListener("load", () => resolve(true), { once: true });
			link.addEventListener("error", () => resolve(false), { once: true });
			document.head.appendChild(link);
		});
		if (!arrived) {
			link.remove();
			return false;
		}
		const loaded = await document.fonts.load(`${face.italic ? "italic" : "normal"} ${face.weight} 16px "${family.replace(/"/g, '\\"')}"`);
		return loaded.length > 0;
	})().catch(() => false);
}

/**
 * Null when the font can be used right away (or never will be), otherwise a
 * promise that settles when it can. Never rejects.
 */
export function prepareFont({ family, weight, style }: { family: string; weight: string; style: string }): Promise<void> | null {
	if (typeof document === "undefined" || INSTALLED.has(family) || !family || isMyFont(family)) return null;
	const italic = style === "italic";
	const face: Face = `${family}|${weightNumber(weight)}|${italic ? "italic" : "normal"}`;
	const state = faces.get(face);
	if (state?.status === "ready") return null;
	if (state?.status === "missing" && Date.now() - state.since < RETRY_MS) return null;
	if (state?.status === "loading") return state.ready;

	let isLate = false;
	const request = requestFace({ family, weight: weightNumber(weight), italic }).then((loaded) => {
		faces.set(face, loaded ? { status: "ready" } : { status: "missing", since: Date.now() });
		if (loaded) missingFamilies.delete(family);
		else missingFamilies.add(family);
		if (!isLate) return;
		lateArrivals++;
		for (const listener of lateListeners) listener();
	});
	const timeout = new Promise<void>((resolve) =>
		setTimeout(() => {
			isLate = true;
			resolve();
		}, WAIT_MS),
	);
	const ready = Promise.race([request, timeout]);
	faces.set(face, { status: "loading", ready });
	return ready;
}

/** Tells when a font shows up after something was already drawn without it. */
export function subscribeToLateFonts(listener: () => void): () => void {
	lateListeners.add(listener);
	return () => lateListeners.delete(listener);
}

export const lateFontCount = () => lateArrivals;

/** Waits for several fonts at once, e.g. before a title is measured. */
export async function prepareFonts(fonts: ReadonlyArray<{ family: string; weight: string; style?: string }>): Promise<void> {
	await Promise.all(fonts.map(({ family, weight, style = "normal" }) => prepareFont({ family, weight, style })));
}
