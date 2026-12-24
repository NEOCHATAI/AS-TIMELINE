import { converter, parse } from "culori";

export interface Rgba {
	r: number;
	g: number;
	b: number;
	a: number;
}

const toRgb = converter("rgb");
const parsed = new Map<string, Rgba>();
const OPAQUE_BLACK: Rgba = { r: 0, g: 0, b: 0, a: 1 };

/** Channels run 0-1. Unreadable colours come back black. */
export function parseColor(color: string): Rgba {
	const known = parsed.get(color);
	if (known) return known;
	const source = parse(color);
	const rgb = source ? toRgb(source) : undefined;
	const value = rgb
		? { r: rgb.r ?? 0, g: rgb.g ?? 0, b: rgb.b ?? 0, a: rgb.alpha ?? 1 }
		: color === "transparent"
			? { r: 0, g: 0, b: 0, a: 0 }
			: OPAQUE_BLACK;
	if (parsed.size > 500) parsed.clear();
	parsed.set(color, value);
	return value;
}

const byte = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 255);

export function formatColor({ r, g, b, a }: Rgba): string {
	return `rgba(${byte(r)},${byte(g)},${byte(b)},${Math.round(Math.min(1, Math.max(0, a)) * 1000) / 1000})`;
}

export function mixColors({ from, to, amount }: { from: string; to: string; amount: number }): string {
	if (amount <= 0) return from;
	if (amount >= 1) return to;
	const a = parseColor(from);
	const b = parseColor(to);
	const at = (key: keyof Rgba) => a[key] + (b[key] - a[key]) * amount;
	return formatColor({ r: at("r"), g: at("g"), b: at("b"), a: at("a") });
}

export function withAlpha({ color, alpha }: { color: string; alpha: number }): string {
	const value = parseColor(color);
	return formatColor({ ...value, a: value.a * alpha });
}

export function hueColor({ hue, lightness = 0.62 }: { hue: number; lightness?: number }): string {
	return `hsl(${Math.round(((hue % 360) + 360) % 360)},95%,${Math.round(lightness * 100)}%)`;
}

function luminance(color: string): number {
	const { r, g, b } = parseColor(color);
	const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
	return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** How far apart two colours are to read: 1 is the same, 21 is black on white. */
export function contrast({ a, b }: { a: string; b: string }): number {
	const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (light + 0.05) / (dark + 0.05);
}

/** The colour itself when it reads well on the background, else near-black or white. */
export function readableOn({ color, background }: { color: string; background: string }): string {
	if (contrast({ a: color, b: background }) >= 3) return color;
	return luminance(background) > 0.3 ? "#111318" : "#ffffff";
}
