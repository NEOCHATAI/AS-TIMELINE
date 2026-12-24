import { ease, type EaseName } from "./easing";
import { noise } from "./random";
import type { EdgeMotionPreset, LoopMotionPreset, MotionState } from "./types";

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
/** 1 at the start, 0 when the clip has arrived; overshoots go below 0. */
const left = (name: EaseName, progress: number) => 1 - ease({ name, progress });
const fade = (progress: number, by = 0.45) => clamp01(progress / by);

function slide({
	x = 0,
	y = 0,
	easing = "expo-out",
	blur = 0,
}: {
	x?: number;
	y?: number;
	easing?: EaseName;
	blur?: number;
}): EdgeMotionPreset["at"] {
	return ({ progress, intensity }) => {
		const away = left(easing, progress) * intensity;
		return {
			dx: x * away,
			dy: y * away,
			blur: blur * Math.max(0, away),
			opacity: progress <= 0 ? 0 : 1,
		};
	};
}

/** Grows out of one edge (or the middle), the way a lower-third bar draws on. */
function grow({ axis, origin }: { axis: "x" | "y"; origin: number }): EdgeMotionPreset["at"] {
	return ({ progress }) => {
		const size = Math.max(0.0001, ease({ name: "expo-out", progress }));
		return {
			...(axis === "x" ? { scaleX: size, originX: origin } : { scaleY: size, originY: origin }),
			opacity: progress <= 0 ? 0 : 1,
		};
	};
}

export const EDGE_MOTIONS: readonly EdgeMotionPreset[] = [
	{ id: "fade", name: "Fade", duration: 0.5, at: ({ progress }) => ({ opacity: ease({ name: "sine-in-out", progress }) }) },
	{
		id: "rise",
		name: "Rise",
		duration: 0.7,
		at: ({ progress, intensity }) => ({ dy: 0.07 * intensity * left("quint-out", progress), opacity: fade(progress) }),
	},
	{
		id: "sink",
		name: "Sink",
		duration: 0.7,
		at: ({ progress, intensity }) => ({ dy: -0.07 * intensity * left("quint-out", progress), opacity: fade(progress) }),
	},
	{
		id: "nudge-right",
		name: "Nudge right",
		duration: 0.7,
		at: ({ progress, intensity }) => ({ dx: -0.05 * intensity * left("quint-out", progress), opacity: fade(progress) }),
	},
	{
		id: "nudge-left",
		name: "Nudge left",
		duration: 0.7,
		at: ({ progress, intensity }) => ({ dx: 0.05 * intensity * left("quint-out", progress), opacity: fade(progress) }),
	},
	{
		id: "pop",
		name: "Pop",
		duration: 0.45,
		at: ({ progress, intensity }) => ({
			scale: Math.max(0, 1 - 0.5 * intensity * left("back-out", progress)),
			opacity: fade(progress, 0.35),
		}),
	},
	{
		id: "spring",
		name: "Spring",
		duration: 0.9,
		at: ({ progress, intensity }) => ({
			scale: Math.max(0, 1 - Math.min(1, 0.9 * intensity) * left("spring", progress)),
			opacity: fade(progress, 0.15),
		}),
	},
	{
		id: "elastic",
		name: "Elastic",
		duration: 1.1,
		at: ({ progress, intensity }) => ({
			scale: Math.max(0, 1 - Math.min(1, 0.8 * intensity) * left("elastic", progress)),
			opacity: fade(progress, 0.1),
		}),
	},
	{
		id: "zoom-in",
		name: "Zoom in",
		duration: 0.7,
		at: ({ progress, intensity }) => ({
			scale: Math.max(0, 1 - 0.3 * intensity * left("expo-out", progress)),
			opacity: fade(progress),
		}),
	},
	{
		id: "zoom-out",
		name: "Zoom out",
		duration: 0.7,
		at: ({ progress, intensity }) => ({
			scale: 1 + 0.35 * intensity * left("expo-out", progress),
			opacity: fade(progress),
		}),
	},
	{
		id: "punch",
		name: "Zoom punch",
		duration: 0.4,
		at: ({ progress, intensity }) => {
			const away = left("expo-out", progress);
			return { scale: 1 + 1.4 * intensity * away, blur: 45 * intensity * away, opacity: fade(progress, 0.25) };
		},
	},
	{ id: "slide-right", name: "Slide right", duration: 0.7, at: slide({ x: -1.05 }) },
	{ id: "slide-left", name: "Slide left", duration: 0.7, at: slide({ x: 1.05 }) },
	{ id: "slide-up", name: "Slide up", duration: 0.7, at: slide({ y: 1.05 }) },
	{ id: "slide-down", name: "Slide down", duration: 0.7, at: slide({ y: -1.05 }) },
	{ id: "whip-right", name: "Whip right", duration: 0.4, at: slide({ x: -1.05, blur: 60 }) },
	{ id: "whip-left", name: "Whip left", duration: 0.4, at: slide({ x: 1.05, blur: 60 }) },
	{ id: "drop", name: "Drop", duration: 0.9, at: slide({ y: -1.05, easing: "bounce" }) },
	{
		id: "blur",
		name: "Blur in",
		duration: 0.7,
		at: ({ progress, intensity }) => ({
			blur: 55 * intensity * left("cubic-out", progress),
			scale: 1 + 0.06 * intensity * left("cubic-out", progress),
			opacity: fade(progress, 0.6),
		}),
	},
	{
		id: "spin",
		name: "Spin in",
		duration: 0.8,
		at: ({ progress, intensity }) => {
			const away = left("expo-out", progress);
			return { rotate: -200 * intensity * away, scale: Math.max(0, 1 - 0.9 * away), opacity: fade(progress, 0.3) };
		},
	},
	{
		id: "swing",
		name: "Swing in",
		duration: 1.1,
		at: ({ progress, intensity }) => ({
			rotate: -38 * intensity * left("elastic", progress),
			originY: -0.5,
			opacity: fade(progress, 0.2),
		}),
	},
	{
		id: "roll",
		name: "Roll in",
		duration: 0.8,
		at: ({ progress, intensity }) => {
			const away = left("quint-out", progress);
			return { dx: -0.4 * intensity * away, rotate: -120 * intensity * away, opacity: fade(progress, 0.3) };
		},
	},
	{
		id: "flip",
		name: "Flip",
		duration: 0.6,
		at: ({ progress }) => ({
			scaleX: Math.max(0.0001, Math.sin((ease({ name: "back-out", progress }) * Math.PI) / 2)),
			opacity: progress <= 0 ? 0 : 1,
		}),
	},
	{
		id: "stretch",
		name: "Stretch",
		duration: 0.7,
		at: ({ progress, intensity }) => {
			const away = left("spring", progress) * intensity;
			return { scaleX: Math.max(0.0001, 1 + 0.6 * away), scaleY: Math.max(0.0001, 1 - 0.8 * away), opacity: fade(progress, 0.2) };
		},
	},
	{ id: "draw-right", name: "Draw from left", duration: 0.6, at: grow({ axis: "x", origin: -0.5 }) },
	{ id: "draw-left", name: "Draw from right", duration: 0.6, at: grow({ axis: "x", origin: 0.5 }) },
	{ id: "draw-out", name: "Draw from middle", duration: 0.6, at: grow({ axis: "x", origin: 0 }) },
	{ id: "draw-down", name: "Draw from top", duration: 0.6, at: grow({ axis: "y", origin: -0.5 }) },
	{ id: "draw-up", name: "Draw from bottom", duration: 0.6, at: grow({ axis: "y", origin: 0.5 }) },
	{
		id: "flicker",
		name: "Flicker on",
		duration: 0.6,
		at: ({ progress, seed }) => {
			const lit = progress > 0.8 || noise({ seconds: progress * 12, rate: 1.5, seed }) > 0.05 - progress * 0.6;
			return { opacity: lit ? 1 : 0.12 };
		},
	},
];

const wave = (seconds: number, hz: number, phase = 0) => Math.sin((seconds * hz + phase) * 2 * Math.PI);

/** Two quick beats, then a pause. */
function heartbeat(seconds: number): number {
	const at = seconds % 1.1;
	const beat = (start: number) => {
		const p = (at - start) / 0.22;
		return p > 0 && p < 1 ? Math.sin(p * Math.PI) : 0;
	};
	return beat(0) + 0.6 * beat(0.24);
}

/** Runs only in the first `active` seconds of each `every` seconds, faded at both ends. */
function burst({ seconds, every, active }: { seconds: number; every: number; active: number }): number {
	const p = (seconds % every) / active;
	return p < 1 ? Math.sin(p * Math.PI) : 0;
}

export const LOOP_MOTIONS: readonly LoopMotionPreset[] = [
	{ id: "ken-burns-in", name: "Ken Burns in", at: ({ progress, intensity }) => ({ scale: 1 + 0.14 * intensity * progress }) },
	{ id: "ken-burns-out", name: "Ken Burns out", at: ({ progress, intensity }) => ({ scale: 1 + 0.14 * intensity * (1 - progress) }) },
	{
		id: "ken-burns-pan",
		name: "Ken Burns pan",
		at: ({ progress, intensity }) => ({ scale: 1 + 0.12 * intensity, dx: 0.05 * intensity * (0.5 - progress) * 2 }),
	},
	{ id: "drift", name: "Drift", at: ({ progress, intensity }) => ({ dx: 0.05 * intensity * (progress - 0.5) }) },
	// A centred clip goes from just off one side of the canvas to just off the other.
	{ id: "roll-up", name: "Credits roll", hasNoStrength: true, at: ({ progress }) => ({ dy: 0.5 - progress, ownY: 0.5 - progress }) },
	{ id: "crawl-left", name: "News crawl", hasNoStrength: true, at: ({ progress }) => ({ dx: 0.5 - progress, ownX: 0.5 - progress }) },
	{
		id: "float",
		name: "Float",
		at: ({ seconds, intensity }) => ({ dy: 0.012 * intensity * wave(seconds, 0.35), rotate: 0.8 * intensity * wave(seconds, 0.24, 0.2) }),
	},
	{ id: "sway", name: "Sway", at: ({ seconds, intensity }) => ({ rotate: 3 * intensity * wave(seconds, 0.4), originY: -0.5 }) },
	{ id: "breathe", name: "Breathe", at: ({ seconds, intensity }) => ({ scale: 1 + 0.025 * intensity * wave(seconds, 0.28) }) },
	{ id: "pulse", name: "Pulse", at: ({ seconds, intensity }) => ({ scale: 1 + 0.07 * intensity * (0.5 - 0.5 * Math.cos(seconds * 2 * Math.PI * 1.1)) }) },
	{ id: "heartbeat", name: "Heartbeat", at: ({ seconds, intensity }) => ({ scale: 1 + 0.12 * intensity * heartbeat(seconds) }) },
	{ id: "bounce", name: "Bounce", at: ({ seconds, intensity }) => ({ dy: -0.03 * intensity * Math.abs(wave(seconds, 0.75)) }) },
	{
		id: "jelly",
		name: "Jelly",
		at: ({ seconds, intensity }) => {
			const amount = 0.05 * intensity * wave(seconds, 1.4);
			return { scaleX: 1 + amount, scaleY: 1 - amount };
		},
	},
	{
		id: "wiggle",
		name: "Wiggle",
		at: ({ seconds, intensity }) => ({ rotate: 5 * intensity * wave(seconds, 6) * burst({ seconds, every: 2, active: 0.7 }) }),
	},
	{
		id: "tada",
		name: "Tada",
		at: ({ seconds, intensity }) => {
			const on = burst({ seconds, every: 2, active: 0.8 });
			return { scale: 1 + 0.12 * intensity * on, rotate: 4 * intensity * on * wave(seconds, 5) };
		},
	},
	{
		id: "shake",
		name: "Shake",
		at: ({ seconds, intensity, seed }) => ({
			dx: 0.008 * intensity * noise({ seconds, rate: 22, seed }),
			dy: 0.012 * intensity * noise({ seconds, rate: 22, seed, salt: 1 }),
			rotate: 0.9 * intensity * noise({ seconds, rate: 18, seed, salt: 2 }),
			// Just enough that a full-screen clip never shows its edges.
			scale: 1 + 0.03 * intensity,
		}),
	},
	{
		id: "handheld",
		name: "Handheld",
		at: ({ seconds, intensity, seed }) => ({
			dx: 0.009 * intensity * noise({ seconds, rate: 1.3, seed }),
			dy: 0.012 * intensity * noise({ seconds, rate: 1.1, seed, salt: 1 }),
			rotate: 0.7 * intensity * noise({ seconds, rate: 0.9, seed, salt: 2 }),
			scale: 1 + 0.04 * intensity,
		}),
	},
	{ id: "spin", name: "Spin", at: ({ seconds, intensity }) => ({ rotate: (seconds * 60 * intensity) % 360 }) },
	{ id: "blink", name: "Blink", at: ({ seconds, intensity }) => ({ opacity: 1 - Math.min(1, 0.85 * intensity) * (0.5 - 0.5 * Math.cos(seconds * 2 * Math.PI * 0.9)) }) },
	{
		id: "orbit",
		name: "Orbit",
		at: ({ seconds, intensity }) => ({ dx: 0.012 * intensity * wave(seconds, 0.3), dy: 0.02 * intensity * wave(seconds, 0.3, 0.25) }),
	},
];

const EDGE_BY_ID = new Map(EDGE_MOTIONS.map((preset) => [preset.id, preset]));
const LOOP_BY_ID = new Map(LOOP_MOTIONS.map((preset) => [preset.id, preset]));

export function getEdgeMotion(id: unknown): EdgeMotionPreset | undefined {
	return typeof id === "string" ? EDGE_BY_ID.get(id) : undefined;
}

export function getLoopMotion(id: unknown): LoopMotionPreset | undefined {
	return typeof id === "string" ? LOOP_BY_ID.get(id) : undefined;
}

export function combineMotion(a: MotionState, b: Partial<MotionState>): MotionState {
	return {
		dx: a.dx + (b.dx ?? 0),
		dy: a.dy + (b.dy ?? 0),
		scale: a.scale * (b.scale ?? 1),
		scaleX: a.scaleX * (b.scaleX ?? 1),
		scaleY: a.scaleY * (b.scaleY ?? 1),
		rotate: a.rotate + (b.rotate ?? 0),
		opacity: a.opacity * (b.opacity ?? 1),
		blur: a.blur + (b.blur ?? 0),
		originX: b.originX ?? a.originX,
		originY: b.originY ?? a.originY,
		ownX: a.ownX + (b.ownX ?? 0),
		ownY: a.ownY + (b.ownY ?? 0),
	};
}
