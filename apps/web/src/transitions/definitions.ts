// Every transition is a pure function of progress, so preview, export and the
// library thumbnails stay identical. A clip with no neighbour uses the `to`
// side: forwards to arrive, backwards to leave.

import type { TransitionDefinition } from "./types";

const ease = (p: number) =>
	p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;

/** Keeps the old clip solid under a cross-fade, then clears it at the end. */
const holding = (p: number) => 1 - p ** 4;

/** 0 at both ends, 1 in the middle. */
const peak = (p: number) => 1 - Math.abs(2 * p - 1);

function dip(type: string, name: string, color: string): TransitionDefinition {
	return {
		type,
		name,
		poster: 0.32,
		at: (p) => ({
			from: { opacity: p < 0.5 ? 1 : 0 },
			to: { opacity: p < 0.5 ? 0 : 1 },
			flash: { color, opacity: peak(p) },
		}),
	};
}

function slide(
	type: string,
	name: string,
	x: number,
	y: number,
): TransitionDefinition {
	return {
		type,
		name,
		at: (p) => {
			const e = ease(p);
			return {
				from: { dx: x * e, dy: y * e },
				to: { dx: -x * (1 - e), dy: -y * (1 - e) },
			};
		},
	};
}

function wipe(
	type: string,
	name: string,
	direction: "left" | "right" | "up" | "down",
): TransitionDefinition {
	return {
		type,
		name,
		at: (p) => ({
			from: {},
			to: { mask: { kind: "wipe", direction, amount: ease(p) } },
		}),
	};
}

export const transitionDefinitions: TransitionDefinition[] = [
	{
		type: "fade",
		name: "Cross dissolve",
		at: (p) => ({ from: { opacity: holding(p) }, to: { opacity: p } }),
	},
	dip("dip-black", "Dip to black", "#000000"),
	dip("dip-white", "Flash white", "#ffffff"),
	{
		type: "zoom-in",
		name: "Zoom in",
		at: (p) => ({
			from: { scale: 1 + ease(p) * 0.7, opacity: holding(p) },
			to: { scale: 0.65 + ease(p) * 0.35, opacity: p },
		}),
	},
	{
		type: "zoom-out",
		name: "Zoom out",
		at: (p) => ({
			from: { scale: 1 - ease(p) * 0.4, opacity: holding(p) },
			to: { scale: 1.7 - ease(p) * 0.7, opacity: p },
		}),
	},
	{
		type: "spin",
		name: "Spin",
		at: (p) => {
			const e = ease(p);
			return {
				from: { rotate: 180 * e, scale: 1 - 0.8 * e, opacity: holding(p) },
				to: { rotate: -180 * (1 - e), scale: 0.2 + 0.8 * e, opacity: p },
			};
		},
	},
	{
		type: "blur",
		name: "Blur",
		at: (p) => ({
			from: { blur: p * 90, opacity: holding(p) },
			to: { blur: (1 - p) * 90, opacity: p },
		}),
	},
	slide("slide-left", "Slide left", -1, 0),
	slide("slide-right", "Slide right", 1, 0),
	slide("slide-up", "Slide up", 0, -1),
	slide("slide-down", "Slide down", 0, 1),
	wipe("wipe-left", "Wipe left", "left"),
	wipe("wipe-right", "Wipe right", "right"),
	wipe("wipe-up", "Wipe up", "up"),
	wipe("wipe-down", "Wipe down", "down"),
	{
		type: "circle-open",
		name: "Circle open",
		at: (p) => ({
			from: {},
			to: { mask: { kind: "circle", amount: ease(p) } },
		}),
	},
	{
		type: "circle-close",
		name: "Circle close",
		at: (p) => ({
			from: {},
			to: { mask: { kind: "circle", amount: 1 - ease(p), inverted: true } },
		}),
	},
	{
		type: "clock",
		name: "Clock wipe",
		at: (p) => ({ from: {}, to: { mask: { kind: "clock", amount: p } } }),
	},
	{
		type: "blinds",
		name: "Blinds",
		at: (p) => ({
			from: {},
			to: { mask: { kind: "blinds", amount: ease(p) } },
		}),
	},
	{
		type: "glitch",
		name: "Glitch",
		at: (p) => {
			const effects = [
				{ type: "glitch", params: { intensity: 100 * Math.min(1, peak(p) * 1.6) } },
			];
			return {
				from: { effects },
				to: { effects, opacity: p < 0.5 ? 0 : 1 },
			};
		},
	},
	{
		type: "pixelate",
		name: "Pixelate",
		at: (p) => ({
			from: {
				effects: [{ type: "pixelate", params: { size: p * 100 } }],
				opacity: holding(p),
			},
			to: {
				effects: [{ type: "pixelate", params: { size: (1 - p) * 100 } }],
				opacity: p,
			},
		}),
	},
];

const BUILTIN_CATEGORIES: Record<string, string> = {
	fade: "Dissolve",
	"dip-black": "Dissolve",
	"dip-white": "Light",
	"zoom-in": "Zoom",
	"zoom-out": "Zoom",
	spin: "Zoom",
	blur: "Dissolve",
	"circle-open": "Shapes",
	"circle-close": "Shapes",
	clock: "Wipe",
	blinds: "Wipe",
	glitch: "Glitch",
	pixelate: "Glitch",
};
for (const definition of transitionDefinitions) {
	definition.category =
		BUILTIN_CATEGORIES[definition.type] ??
		(definition.type.startsWith("slide") ? "Slide" : "Wipe");
}

const byType = new Map(
	transitionDefinitions.map((definition) => [definition.type, definition]),
);

export function getTransition(type: string): TransitionDefinition | undefined {
	return byType.get(type);
}

/** Every transition: the ones above, then the library, then imports. */
export function getAllTransitions(): TransitionDefinition[] {
	return [...byType.values()];
}

/** Adds a library or imported transition. */
export function registerTransition(definition: TransitionDefinition): void {
	byType.set(definition.type, definition);
}

export function unregisterTransition(type: string): void {
	if (!transitionDefinitions.some((definition) => definition.type === type)) byType.delete(type);
}

export const DEFAULT_TRANSITION_SECONDS = 0.5;
export const MIN_TRANSITION_SECONDS = 0.1;
export const MAX_TRANSITION_SECONDS = 3;
