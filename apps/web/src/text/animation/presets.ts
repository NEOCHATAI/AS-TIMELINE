import { hash, noise } from "@/motion/random";
import type { PieceContext, PieceState, TextEdgePreset, TextLoopPreset } from "./types";

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
/** Fully visible after the first `by` of a piece's own time. */
const fade = ({ raw }: PieceContext, by = 0.5) => clamp01(raw / by);
const size = (value: number) => ({ scaleX: Math.max(0.001, value), scaleY: Math.max(0.001, value) });
const shown = ({ raw }: PieceContext) => (raw > 0 ? 1 : 0);

const NARROW = "1!|/:;i[]";
const CAPITALS = "ABCDEFHKLNPRSTUVXYZ023456789#$%&";
const SMALL = "abcdeghknopqsuvxz023456789+=?";
/** A stand-in about as wide as the letter it hides, so they don't run into each other. */
function randomLetter({ context, tick }: { context: PieceContext; tick: number }): string {
	const { text } = context;
	const pool = /^[ijlrtfI1.,'!|]/.test(text) ? NARROW : text === text.toUpperCase() ? CAPITALS : SMALL;
	return pool[Math.floor(hash({ seed: Math.floor(context.random(9) * 1e6), index: tick }) * pool.length)];
}

export const TEXT_EDGE_PRESETS: readonly TextEdgePreset[] = [
	{ id: "fade", name: "Fade", category: "Basic", unit: "all", ease: "sine-in-out", each: 0.6, gap: 0, at: ({ p }) => ({ opacity: p }) },
	{
		id: "fade-up",
		name: "Fade up",
		category: "Basic",
		unit: "word",
		ease: "quint-out",
		each: 0.8,
		gap: 0.07,
		reach: 0.7,
		at: (c) => ({ y: 0.7 * (1 - c.p) * c.intensity, opacity: fade(c) }),
	},
	{
		id: "fade-down",
		name: "Fade down",
		category: "Basic",
		unit: "word",
		ease: "quint-out",
		each: 0.8,
		gap: 0.07,
		reach: 0.7,
		at: (c) => ({ y: -0.7 * (1 - c.p) * c.intensity, opacity: fade(c) }),
	},
	{
		id: "slide-in",
		name: "Slide in",
		category: "Basic",
		unit: "line",
		ease: "expo-out",
		each: 0.9,
		gap: 0.12,
		reach: 2.2,
		at: (c) => ({ x: -2.2 * (1 - c.p) * c.intensity, opacity: fade(c) }),
	},
	{
		id: "letters-fade",
		name: "Letter fade",
		category: "Basic",
		unit: "char",
		ease: "sine-out",
		each: 0.5,
		gap: 0.035,
		at: (c) => ({ opacity: c.p }),
	},
	{
		id: "letters-up",
		name: "Letters up",
		category: "Basic",
		unit: "char",
		ease: "quint-out",
		each: 0.7,
		gap: 0.03,
		reach: 0.6,
		at: (c) => ({ y: 0.6 * (1 - c.p) * c.intensity, opacity: fade(c) }),
	},
	{
		id: "random-fade",
		name: "Random fade",
		category: "Basic",
		unit: "char",
		order: "random",
		ease: "sine-out",
		each: 0.45,
		gap: 0.03,
		at: (c) => ({ opacity: c.p }),
	},
	{
		id: "typewriter",
		name: "Typewriter",
		category: "Basic",
		unit: "char",
		ease: "linear",
		each: 0.001,
		gap: 0.05,
		caret: true,
		background: "still",
		at: (c) => ({ opacity: shown(c) }),
	},
	{
		id: "words",
		name: "Word by word",
		category: "Basic",
		unit: "word",
		ease: "linear",
		each: 0.001,
		gap: 0.18,
		at: (c) => ({ opacity: shown(c) }),
	},

	{
		id: "mask-up",
		name: "Slide mask reveal",
		category: "Reveal",
		unit: "word",
		ease: "expo-out",
		each: 0.95,
		gap: 0.06,
		clip: true,
		at: (c) => ({ y: 1.25 * (1 - c.p), opacity: shown(c) }),
	},
	{
		id: "mask-down",
		name: "Mask drop",
		category: "Reveal",
		unit: "word",
		ease: "expo-out",
		each: 0.95,
		gap: 0.06,
		clip: true,
		at: (c) => ({ y: -1.25 * (1 - c.p), opacity: shown(c) }),
	},
	{
		id: "mask-letters",
		name: "Masked letters",
		category: "Reveal",
		unit: "char",
		ease: "expo-out",
		each: 0.8,
		gap: 0.03,
		clip: true,
		at: (c) => ({ y: 1.25 * (1 - c.p), rotate: 12 * (1 - c.p) * c.intensity, opacity: shown(c) }),
	},
	{
		id: "mask-lines",
		name: "Lines up",
		category: "Reveal",
		unit: "line",
		ease: "expo-out",
		each: 1,
		gap: 0.12,
		clip: true,
		at: (c) => ({ y: 1.25 * (1 - c.p), opacity: shown(c) }),
	},
	{
		id: "wipe",
		name: "Wipe",
		category: "Reveal",
		unit: "line",
		ease: "cubic-in-out",
		each: 0.8,
		gap: 0.15,
		background: "wipe",
		at: (c) => ({ revealTo: c.p }),
	},
	{
		id: "wipe-center",
		name: "Open from centre",
		category: "Reveal",
		unit: "line",
		ease: "expo-in-out",
		each: 0.9,
		gap: 0.12,
		at: (c) => ({ revealFrom: 0.5 - c.p / 2, revealTo: 0.5 + c.p / 2 }),
	},
	{
		id: "highlight-sweep",
		name: "Highlight sweep",
		category: "Reveal",
		unit: "line",
		ease: "linear",
		each: 1.05,
		gap: 0.15,
		background: "wipe",
		bar: (raw) => {
			if (raw <= 0 || raw >= 1) return null;
			const head = 1 - (1 - clamp01(raw / 0.5)) ** 4;
			const tail = raw < 0.5 ? 0 : 1 - (1 - (raw - 0.5) / 0.5) ** 4;
			return { from: tail, to: head, over: false };
		},
		at: (c) => ({ revealTo: 1 - (1 - clamp01(c.raw / 0.5)) ** 4 }),
	},
	{
		id: "block-reveal",
		name: "Block reveal",
		category: "Reveal",
		unit: "line",
		ease: "linear",
		each: 1,
		gap: 0.14,
		bar: (raw) => {
			if (raw <= 0 || raw >= 1) return null;
			const grow = 1 - (1 - clamp01(raw / 0.48)) ** 4;
			const leave = raw < 0.52 ? 0 : 1 - (1 - (raw - 0.52) / 0.48) ** 4;
			return { from: leave, to: grow, over: true };
		},
		at: (c) => ({ revealTo: c.raw < 0.52 ? 0 : 1 - (1 - (c.raw - 0.52) / 0.48) ** 4 }),
	},

	{
		id: "pop",
		name: "Pop",
		category: "Energetic",
		unit: "char",
		ease: "back-out",
		each: 0.45,
		gap: 0.03,
		reach: 0.3,
		at: (c) => ({ ...size(1 - Math.min(1, c.intensity) * (1 - c.p)), opacity: fade(c, 0.3) }),
	},
	{
		id: "word-pop",
		name: "Word pop",
		category: "Energetic",
		unit: "word",
		ease: "back-out",
		each: 0.4,
		gap: 0.1,
		reach: 0.5,
		at: (c) => ({ ...size(1 - 0.6 * c.intensity * (1 - c.p)), opacity: fade(c, 0.3) }),
	},
	{
		id: "spring",
		name: "Spring scale",
		category: "Energetic",
		unit: "char",
		ease: "spring",
		each: 0.95,
		gap: 0.035,
		reach: 0.4,
		at: (c) => ({ ...size(1 - Math.min(1, c.intensity) * (1 - c.p)), y: 0.35 * (1 - c.p) * c.intensity, opacity: fade(c, 0.15) }),
	},
	{
		id: "bounce",
		name: "Bounce",
		category: "Energetic",
		unit: "char",
		ease: "bounce",
		each: 0.9,
		gap: 0.04,
		reach: 1.6,
		at: (c) => ({ y: -1.6 * (1 - c.p) * c.intensity, opacity: fade(c, 0.12) }),
	},
	{
		id: "drop",
		name: "Drop",
		category: "Energetic",
		unit: "char",
		ease: "back-out",
		each: 0.6,
		gap: 0.035,
		reach: 1.4,
		at: (c) => ({ y: -1.2 * (1 - c.p) * c.intensity, rotate: 24 * c.signed() * (1 - c.p) * c.intensity, opacity: fade(c, 0.3) }),
	},
	{
		id: "swing-up",
		name: "Swing up",
		category: "Energetic",
		unit: "char",
		ease: "back-out",
		each: 0.7,
		gap: 0.03,
		reach: 1,
		at: (c) => ({ y: 0.9 * (1 - c.p) * c.intensity, rotate: -40 * (1 - c.p) * c.intensity, opacity: fade(c, 0.3) }),
	},
	{
		id: "flip",
		name: "Flip",
		category: "Energetic",
		unit: "char",
		ease: "back-out",
		each: 0.6,
		gap: 0.04,
		reach: 0.4,
		at: (c) => ({ scaleX: Math.max(0.001, Math.sin((c.p * Math.PI) / 2)), skew: 24 * (1 - c.p) * c.intensity, opacity: fade(c, 0.2) }),
	},
	{
		id: "flip-up",
		name: "Flip up",
		category: "Energetic",
		unit: "word",
		ease: "back-out",
		each: 0.65,
		gap: 0.08,
		reach: 0.6,
		at: (c) => ({ scaleY: Math.max(0.001, c.p), y: 0.5 * (1 - c.p), opacity: fade(c, 0.25) }),
	},
	{
		id: "slam",
		name: "Slam",
		category: "Energetic",
		unit: "word",
		ease: "expo-out",
		each: 0.5,
		gap: 0.14,
		reach: 3,
		at: (c) => ({ ...size(1 + 1.8 * (1 - c.p) * c.intensity), blur: 0.16 * (1 - c.p) * c.intensity, opacity: fade(c, 0.25) }),
	},
	{
		id: "stretch",
		name: "Stretch",
		category: "Energetic",
		unit: "char",
		ease: "spring",
		each: 0.9,
		gap: 0.03,
		reach: 1.2,
		at: (c) => ({
			scaleY: Math.max(0.001, 1 + 1.5 * (1 - c.p) * c.intensity),
			scaleX: Math.max(0.001, 1 - 0.5 * Math.min(1, c.intensity) * (1 - c.p)),
			opacity: fade(c, 0.2),
		}),
	},
	{
		id: "elastic",
		name: "Elastic",
		category: "Energetic",
		unit: "char",
		order: "center",
		ease: "elastic",
		each: 1.1,
		gap: 0.03,
		reach: 1.2,
		at: (c) => ({ y: 0.9 * (1 - c.p) * c.intensity, opacity: fade(c, 0.1) }),
	},
	{
		id: "wave",
		name: "Wave",
		category: "Energetic",
		unit: "char",
		ease: "linear",
		each: 1.1,
		gap: 0.035,
		reach: 1,
		at: (c) => ({
			y: Math.cos(c.raw * Math.PI * 2.5) * 0.85 * (1 - c.raw) ** 2 * c.intensity,
			opacity: fade(c, 0.2),
		}),
	},
	{
		id: "spin",
		name: "Spin letters",
		category: "Energetic",
		unit: "char",
		ease: "expo-out",
		each: 0.8,
		gap: 0.035,
		reach: 0.5,
		at: (c) => ({ rotate: -180 * (1 - c.p) * c.intensity, ...size(0.2 + 0.8 * c.p), opacity: fade(c, 0.3) }),
	},
	{
		id: "scatter",
		name: "Gather",
		category: "Energetic",
		unit: "char",
		order: "random",
		ease: "expo-out",
		each: 1.1,
		gap: 0.012,
		reach: 4,
		at: (c) => ({
			x: 4 * c.signed(1) * (1 - c.p) * c.intensity,
			y: 2.6 * c.signed(2) * (1 - c.p) * c.intensity,
			rotate: 160 * c.signed(3) * (1 - c.p),
			...size(1 + 0.8 * c.signed(4) * (1 - c.p)),
			opacity: fade(c, 0.4),
		}),
	},

	{
		id: "tracking",
		name: "Tracking in",
		category: "Cinematic",
		unit: "char",
		ease: "expo-out",
		each: 1.6,
		gap: 0,
		reach: 6,
		at: (c) => ({ tracking: 0.7 * (1 - c.p) * c.intensity, opacity: fade(c, 0.6) }),
	},
	{
		id: "tracking-out",
		name: "Tracking open",
		category: "Cinematic",
		unit: "char",
		ease: "quint-out",
		each: 1.6,
		gap: 0,
		at: (c) => ({ tracking: -0.35 * (1 - c.p) * Math.min(1.4, c.intensity), opacity: fade(c, 0.6) }),
	},
	{
		id: "blur",
		name: "Blur in",
		category: "Cinematic",
		unit: "char",
		ease: "cubic-out",
		each: 0.8,
		gap: 0.035,
		reach: 1,
		at: (c) => ({ blur: 0.3 * (1 - c.p) * c.intensity, opacity: fade(c, 0.7) }),
	},
	{
		id: "soft-focus",
		name: "Soft focus",
		category: "Cinematic",
		unit: "word",
		ease: "cubic-out",
		each: 1.1,
		gap: 0.12,
		reach: 1.4,
		at: (c) => ({ blur: 0.45 * (1 - c.p) * c.intensity, y: 0.25 * (1 - c.p), ...size(1 + 0.12 * (1 - c.p)), opacity: fade(c, 0.8) }),
	},
	{
		id: "cinematic",
		name: "Cinematic",
		category: "Cinematic",
		unit: "char",
		order: "center",
		ease: "quint-out",
		each: 2,
		gap: 0.02,
		reach: 4,
		at: (c) => ({ tracking: 0.35 * (1 - c.p) * c.intensity, blur: 0.18 * (1 - c.p) * c.intensity, opacity: fade(c, 0.7) }),
	},
	{
		id: "bloom",
		name: "From the middle",
		category: "Cinematic",
		unit: "char",
		order: "center",
		ease: "quint-out",
		each: 0.9,
		gap: 0.05,
		reach: 0.4,
		at: (c) => ({ ...size(1 - 0.4 * (1 - c.p) * c.intensity), opacity: fade(c, 0.6) }),
	},
	{
		id: "color-wash",
		name: "Colour in",
		category: "Cinematic",
		unit: "char",
		ease: "cubic-in-out",
		each: 0.9,
		gap: 0.04,
		reach: 0.3,
		at: (c) => ({ accent: 1 - c.p, y: 0.25 * (1 - c.p) * c.intensity, opacity: fade(c, 0.3) }),
	},
	{
		id: "skew",
		name: "Skew slide",
		category: "Cinematic",
		unit: "word",
		ease: "expo-out",
		each: 0.9,
		gap: 0.07,
		reach: 2,
		at: (c) => ({ x: 1.6 * (1 - c.p) * c.intensity, skew: -28 * (1 - c.p) * c.intensity, opacity: fade(c, 0.4) }),
	},

	{
		id: "glitch",
		name: "Glitch in",
		category: "Digital",
		unit: "char",
		order: "random",
		ease: "linear",
		each: 0.7,
		gap: 0.012,
		reach: 1.2,
		at: (c) => {
			if (c.raw >= 1) return {};
			const tick = Math.floor(c.seconds * 24);
			const jump = (salt: number) => hash({ seed: tick * 31 + c.index, index: salt }) * 2 - 1;
			const calm = (1 - c.raw) * c.intensity;
			return {
				x: jump(1) > 0.35 ? 0.35 * jump(2) * calm : 0,
				y: jump(3) > 0.6 ? 0.3 * jump(4) * calm : 0,
				split: 0.09 * calm * (0.5 + Math.abs(jump(5))),
				opacity: c.raw <= 0 || (jump(6) > 0.45 && c.raw < 0.7) ? 0 : 1,
			};
		},
	},
	{
		id: "scramble",
		name: "Decode",
		category: "Digital",
		unit: "char",
		ease: "linear",
		each: 0.55,
		gap: 0.045,
		at: (c) => {
			if (c.raw <= 0) return { opacity: 0 };
			if (c.raw >= 1 || /[\s.,'’·•|-]/.test(c.text)) return {};
			return { replace: randomLetter({ context: c, tick: Math.floor(c.seconds * 18) }), accent: 1 - c.raw, opacity: 0.85 };
		},
	},
	{
		id: "neon",
		name: "Neon flicker",
		category: "Digital",
		unit: "char",
		order: "random",
		ease: "linear",
		each: 1,
		gap: 0.02,
		at: (c) => {
			if (c.raw >= 1) return {};
			const on = noise({ seconds: c.raw * 10, rate: 2.2, seed: Math.floor(c.random() * 1e5) }) > 0.15 - c.raw * 1.1;
			return { opacity: c.raw <= 0 ? 0 : on ? 1 : 0.12 };
		},
	},
	{
		id: "rgb-split",
		name: "Colour split",
		category: "Digital",
		unit: "all",
		ease: "expo-out",
		each: 0.9,
		gap: 0,
		reach: 0.8,
		at: (c) => ({ split: 0.45 * (1 - c.p) * c.intensity, opacity: fade(c, 0.35) }),
	},
	{
		id: "scan",
		name: "Digital rise",
		category: "Digital",
		unit: "char",
		order: "random",
		ease: "expo-out",
		each: 0.6,
		gap: 0.02,
		clip: true,
		at: (c) => ({
			y: (c.random(1) > 0.5 ? 1.2 : -1.2) * (1 - c.p),
			accent: 1 - c.p,
			opacity: shown(c),
		}),
	},
];

const TURN = Math.PI * 2;
const wave = ({ seconds, hz, delay = 0 }: { seconds: number; hz: number; delay?: number }) => Math.sin((seconds * hz - delay) * TURN);

export const TEXT_LOOP_PRESETS: readonly TextLoopPreset[] = [
	{
		id: "wave",
		name: "Wave",
		unit: "char",
		reach: 0.3,
		at: ({ seconds, index, spread, intensity }) => ({ y: 0.14 * intensity * wave({ seconds, hz: 0.7, delay: index * 0.06 * spread }) }),
	},
	{
		id: "bounce",
		name: "Bounce",
		unit: "char",
		reach: 0.4,
		at: ({ seconds, index, spread, intensity }) => {
			const at = (((seconds - index * 0.06 * spread) % 1.6) + 1.6) % 1.6;
			return { y: at < 0.5 ? -0.32 * intensity * Math.sin((at / 0.5) * Math.PI) : 0 };
		},
	},
	{ id: "float", name: "Float", unit: "all", reach: 0.2, at: ({ seconds, intensity }) => ({ y: 0.09 * intensity * wave({ seconds, hz: 0.35 }), rotate: 0.7 * intensity * wave({ seconds, hz: 0.22 }) }) },
	{
		id: "pulse",
		name: "Pulse",
		unit: "all",
		reach: 0.3,
		at: ({ seconds, intensity }) => size(1 + 0.06 * intensity * (0.5 - 0.5 * Math.cos(seconds * TURN * 1.1))),
	},
	{
		id: "word-pulse",
		name: "Word pulse",
		unit: "word",
		reach: 0.4,
		at: ({ seconds, index, count, intensity }) => {
			const at = (seconds * 2.2) % (count + 1);
			const p = at - index;
			return p > 0 && p < 1 ? size(1 + 0.16 * intensity * Math.sin(p * Math.PI)) : {};
		},
	},
	{
		id: "swing",
		name: "Swing",
		unit: "char",
		reach: 0.2,
		at: ({ seconds, index, spread, intensity }) => ({ rotate: 9 * intensity * wave({ seconds, hz: 0.8, delay: index * 0.09 * spread }) }),
	},
	{
		id: "jitter",
		name: "Hand drawn",
		unit: "char",
		reach: 0.2,
		at: ({ seconds, index, intensity, seed }) => {
			const tick = Math.floor(seconds * 8);
			const jump = (salt: number) => hash({ seed: seed + tick * 57, index, salt }) * 2 - 1;
			return { x: 0.025 * intensity * jump(1), y: 0.03 * intensity * jump(2), rotate: 3 * intensity * jump(3) };
		},
	},
	{
		id: "shake",
		name: "Shake",
		unit: "all",
		reach: 0.3,
		at: ({ seconds, intensity, seed }) => ({
			x: 0.07 * intensity * noise({ seconds, rate: 24, seed }),
			y: 0.07 * intensity * noise({ seconds, rate: 24, seed, salt: 1 }),
			rotate: 1.2 * intensity * noise({ seconds, rate: 20, seed, salt: 2 }),
		}),
	},
	{ id: "rainbow", name: "Rainbow", unit: "char", at: ({ seconds, index, spread }) => ({ hue: seconds * 120 - index * 18 * spread }) },
	{
		id: "shimmer",
		name: "Shimmer",
		unit: "char",
		at: ({ seconds, across, intensity }) => {
			const at = ((seconds * 0.55) % 1.6) - 0.3;
			return { accent: Math.min(1, intensity) * Math.exp(-(((across - at) / 0.09) ** 2)) };
		},
	},
	{
		id: "flicker",
		name: "Neon buzz",
		unit: "all",
		at: ({ seconds, intensity, seed }) => ({
			opacity: noise({ seconds, rate: 11, seed }) > 0.72 ? 1 - Math.min(0.9, 0.55 * intensity) : 1,
		}),
	},
	{
		id: "glitch",
		name: "Glitch",
		unit: "char",
		reach: 0.4,
		at: ({ seconds, index, intensity, seed }) => {
			const on = noise({ seconds, rate: 3, seed }) > 0.35;
			if (!on) return {};
			const tick = Math.floor(seconds * 20);
			const jump = (salt: number) => hash({ seed: seed + tick * 13, index, salt }) * 2 - 1;
			return { split: 0.06 * intensity, x: jump(1) > 0.75 ? 0.18 * intensity * jump(2) : 0 };
		},
	},
	{
		id: "breathe",
		name: "Breathing space",
		unit: "char",
		reach: 1,
		at: ({ seconds, intensity }) => ({ tracking: 0.035 * intensity * (1 + wave({ seconds, hz: 0.22 })) }),
	},
	{
		id: "blink",
		name: "Blink",
		unit: "all",
		at: ({ seconds, intensity }) => ({ opacity: seconds % 1 < 0.55 ? 1 : 1 - Math.min(1, intensity) }),
	},
];

const EDGE_BY_ID = new Map(TEXT_EDGE_PRESETS.map((preset) => [preset.id, preset]));
const LOOP_BY_ID = new Map(TEXT_LOOP_PRESETS.map((preset) => [preset.id, preset]));

export const getTextEdgePreset = (id: unknown) => (typeof id === "string" ? EDGE_BY_ID.get(id) : undefined);
export const getTextLoopPreset = (id: unknown) => (typeof id === "string" ? LOOP_BY_ID.get(id) : undefined);

export function combineStates(a: PieceState, b: Partial<PieceState>): PieceState {
	return {
		x: a.x + (b.x ?? 0),
		y: a.y + (b.y ?? 0),
		scaleX: a.scaleX * (b.scaleX ?? 1),
		scaleY: a.scaleY * (b.scaleY ?? 1),
		rotate: a.rotate + (b.rotate ?? 0),
		skew: a.skew + (b.skew ?? 0),
		opacity: a.opacity * Math.min(1, Math.max(0, b.opacity ?? 1)),
		blur: a.blur + Math.max(0, b.blur ?? 0),
		accent: Math.max(a.accent, Math.min(1, Math.max(0, b.accent ?? 0))),
		hue: b.hue ?? a.hue,
		tracking: a.tracking + (b.tracking ?? 0),
		split: a.split + (b.split ?? 0),
		replace: b.replace ?? a.replace,
		revealFrom: Math.max(a.revealFrom, b.revealFrom ?? 0),
		revealTo: Math.min(a.revealTo, b.revealTo ?? 1),
	};
}
