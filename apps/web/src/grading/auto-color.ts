// Sets white balance, light and contrast from the picture itself. The answer is
// ordinary slider values, kept small: it repairs a picture, it doesn't style it.
//
// White balance follows the vote in light-vote.ts, as far as it's certain. A
// sunset or a green forest has colours that don't agree, so it stays.

import { hueOf, luma, oklab, type Rgb, smoothstep, toLinear } from "./color-math";
import { basicMap, type BasicValues, type ColorMap, whiteBalanceFor } from "./grade-math";
import { findLight, gainsOf } from "./light-vote";
import { type Colors, mapColors, percentile, sortedBrightness } from "./samples";
import { skinLikenessOfLab } from "@/skin/skin-model";

export type AutoValues = Pick<BasicValues, "temperature" | "tint" | "exposure" | "contrast" | "highlights" | "shadows" | "whites" | "blacks">;

/** The most a white balance may change, and the most when the whole picture agrees on it. */
const LIMITS = { temperature: [45, 80], tint: [20, 45] } as const;

const NOTHING: AutoValues = { temperature: 0, tint: 0, exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0 };

export function solveAutoColor({
	colors,
	after,
}: {
	/** The clip's colours as "Basic correction" gets them. */
	colors: Colors;
	/** What the clip's other colour tools do after it. */
	after?: ColorMap | null;
}): AutoValues {
	const mood = moodOf(colors);
	const balance = whiteBalance({ colors, mood });
	const light = solveLight({ colors, after, balance, mood });
	return { ...balance, ...light };
}

/** How sure we are that the picture is meant to be ordinary, 0.2 to 1. Night and dusk are meant as they are. */
interface Mood {
	light: number;
	color: number;
}

function moodOf(colors: Colors): Mood {
	const sorted = sortedBrightness(colors);
	const [middle, bright] = [percentile(sorted, 0.5), percentile(sorted, 0.99)];
	// Underexposed pictures are dark all over. At night a few lights are bright and the rest is far below them.
	const depth = toLinear(middle) / Math.max(1e-4, toLinear(bright));
	const isOrdinary = Math.max(smoothstep(0.02, 0.085, depth), smoothstep(0.24, 0.32, middle));

	// Glowing orange or pink high up and none of it further down: a low sun.
	const cut = percentile(sorted, 0.85);
	const [bottom, top] = [percentile(sorted, 0.05), percentile(sorted, 0.4)];
	const warmth = { high: 0, highCount: 0, low: 0, lowCount: 0 };
	let cool = 0;
	let coolCount = 0;
	const color: Rgb = [0, 0, 0];
	for (let i = 0; i < colors.length; i += 3) {
		color[0] = colors[i];
		color[1] = colors[i + 1];
		color[2] = colors[i + 2];
		const brightness = luma(...color);
		const [, a, b] = oklab(color);
		const hue = hueOf(a, b);
		const isWarm = hue < 95 || hue > 345;
		const chroma = Math.hypot(a, b);
		if (brightness >= cut) {
			warmth.highCount++;
			if (isWarm) warmth.high += chroma;
		} else if (brightness >= bottom && brightness <= top) {
			warmth.lowCount++;
			// The same light on something dark gives less chroma for the same cast.
			if (isWarm) warmth.low += chroma * (cut / Math.max(0.05, brightness)) ** 0.6;
		}
		if (brightness > 0.04) {
			coolCount++;
			if (hue > 215 && hue < 300) cool += Math.min(1, chroma / 0.04);
		}
	}
	const glow = warmth.high / Math.max(1, warmth.highCount);
	const spread = glow - warmth.low / Math.max(1, warmth.lowCount);
	const sunset = smoothstep(0.075, 0.12, glow) * smoothstep(0.02, 0.05, spread);
	// Dark, and blue nearly everywhere: moonlight, or the hour after sunset.
	const blueHour = smoothstep(0.55, 0.8, cool / Math.max(1, coolCount)) * (1 - smoothstep(0.22, 0.34, middle));
	const ordinary = Math.min(isOrdinary, 1 - blueHour);
	return { light: 0.2 + 0.8 * Math.min(ordinary, 1 - 0.8 * sunset), color: 0.2 + 0.8 * Math.min(ordinary, 1 - sunset) };
}

export function whiteBalance({ colors, mood = { light: 1, color: 1 } }: { colors: Colors; mood?: Mood }): { temperature: number; tint: number } {
	const vote = findLight(colors);
	if (!vote) return { temperature: 0, tint: 0 };
	const { light, support, whiteSupport, blue } = vote;
	// Sky and water are blue in good light too.
	const isOutside = light.warm < 0 ? smoothstep(0.2, 0.45, blue) : 0;
	// Orange with pink in it is a face, strong green is leaves.
	const isThing = Math.max(smoothstep(0.2, 0.33, light.warm) * smoothstep(0.03, 0.09, -light.green), smoothstep(0.2, 0.28, Math.abs(light.green)));
	// Something that is grey already says the light is fine, and that the rest is just that colour.
	const alreadyGrey = smoothstep(0.35, 0.6, whiteSupport / Math.max(1e-6, support)) * smoothstep(0.03, 0.07, Math.hypot(light.warm, light.green));
	const sure = smoothstep(0.0025, 0.009, support) * mood.color * (1 - isOutside) * (1 - isThing) * (1 - alreadyGrey);
	const agreed = smoothstep(0.009, 0.015, support);
	const [mostTemperature, mostTint] = [LIMITS.temperature, LIMITS.tint].map(([low, high]) => low + (high - low) * agreed);

	let share = 0.95 * sure;
	const correct = () => {
		const [warm, green] = [light.warm * share, light.green * share];
		return whiteBalanceFor(gainsOf({ warm, green }));
	};
	while (share > 0.02 && (Math.abs(correct().temperature) > mostTemperature || Math.abs(correct().tint) > mostTint)) share *= 0.95;
	const wanted = correct();
	const kept = keepSkin({ colors, ...wanted });
	return { temperature: settle(wanted.temperature * kept, 3), tint: settle(wanted.tint * kept, 3) };
}

/** Pale walls and greys also pass the wide test. */
const isClearlySkin = (lab: Rgb): boolean => Math.hypot(lab[1], lab[2]) > 0.035 && skinLikenessOfLab(lab, { spread: -6 }) > 0.7;

/** How much of a correction can be made before skin stops looking like skin. */
function keepSkin({ colors, temperature, tint }: { colors: Colors; temperature: number; tint: number }): number {
	const skin: Rgb[] = [];
	for (let i = 0; i < colors.length; i += 3) {
		const color: Rgb = [colors[i], colors[i + 1], colors[i + 2]];
		const lab = oklab(color);
		if (isClearlySkin(lab)) skin.push(color);
	}
	if (skin.length < colors.length / 3 / 50) return 1;
	const chromaBefore = medianOf(skin.map((color) => { const [, a, b] = oklab(color); return Math.hypot(a, b); }));
	const looksRight = (share: number) => {
		const map = basicMap({ temperature: temperature * share, tint: tint * share });
		const after = skin.map((color) => {
			const out: Rgb = [...color];
			map(out);
			return oklab(out);
		});
		const [a, b] = [medianOf(after.map((lab) => lab[1])), medianOf(after.map((lab) => lab[2]))];
		const hue = hueOf(a, b);
		return hue > 32 && hue < 90 && Math.hypot(a, b) > Math.max(0.02, chromaBefore * 0.4);
	};
	for (let share = 1; share > 0; share -= 0.1) if (looksRight(share)) return share;
	return 0;
}

function medianOf(values: number[]): number {
	return percentile(values.toSorted((a, b) => a - b), 0.5);
}

function solveLight({
	colors,
	after,
	balance,
	mood,
}: {
	colors: Colors;
	after?: ColorMap | null;
	balance: { temperature: number; tint: number };
	mood: Mood;
}): Omit<AutoValues, "temperature" | "tint"> {
	const values: AutoValues = { ...NOTHING, ...balance };
	const look = (change: Partial<AutoValues> = {}) => {
		const sorted = sortedBrightness(mapColors({ colors, maps: [basicMap({ ...values, ...change }), after] }));
		const at = (share: number) => percentile(sorted, share);
		return {
			darkest: at(0.01),
			dark: at(0.05),
			// Not only the median: half sky, half street has none to speak of.
			middle: (at(0.3) + at(0.5) * 2 + at(0.7)) / 4,
			bright: at(0.95),
			brightest: at(0.99),
		};
	};

	const start = look();
	const { skin, clipped } = makeup(colors);
	const [least, most] = [0.35, 0.58];
	// One plain colour has no light and dark to set right.
	const variety = smoothstep(0.03, 0.12, start.bright - start.dark);
	const amount = mood.light * variety;
	let exposure = 0;
	if (start.brightest < 0.8 && start.middle >= least) {
		// Nothing in it is bright, though it isn't dark either: a white wall that came out grey.
		// If nothing is dark as well, it's contrast that is missing.
		exposure = solve({ low: 0, high: 1, goal: start.brightest + (0.86 - start.brightest) * 0.75, read: (value) => look({ exposure: value }).brightest }) * (1 - 0.75 * smoothstep(0.2, 0.5, skin)) * (1 - smoothstep(0.06, 0.16, start.darkest));
	} else if (start.middle < least) {
		exposure = solve({ low: 0, high: 1.5, goal: start.middle + (least - start.middle) * 0.85, read: (value) => look({ exposure: value }).middle });
		// What is bright already may come close to white, not go over it.
		const room = solve({ low: 0, high: 1.5, goal: Math.max(0.965, start.brightest), read: (value) => look({ exposure: value }).brightest });
		// A face that fills the picture is as dark as the person is.
		exposure = Math.min(exposure, room + 0.3) * (1 - 0.75 * smoothstep(0.2, 0.5, skin));
	} else if (start.middle > most) {
		// Snow is bright as well. Only a picture that lost its highlights got too much light.
		const isTooMuch = smoothstep(0.01, 0.1, clipped);
		exposure = solve({ low: -0.8, high: 0, goal: start.middle + (most - start.middle) * 0.6, read: (value) => look({ exposure: value }).middle }) * (0.15 + 0.85 * isTooMuch);
	}
	values.exposure = exposure * amount;

	const lit = look();
	if (lit.bright > 0.95 && start.bright <= 0.95) values.highlights = -Math.min(30, (lit.bright - 0.95) * 500) * amount;
	const spread = lit.bright - lit.dark;
	const goal = 0.64;
	if (spread < goal) {
		// Part of the way: fog and close-ups are meant to be soft.
		const wanted = spread + (goal - spread) * 0.6;
		values.contrast = solve({ low: 0, high: 28, goal: wanted, read: (value) => { const { bright, dark } = look({ contrast: value }); return bright - dark; } }) * amount;
	}
	const bent = look();
	if (bent.darkest > 0.06) values.blacks = -Math.min(30, (bent.darkest - 0.06) * 400) * amount;
	if (bent.brightest < 0.85) values.whites = Math.min(20, (0.85 - bent.brightest) * 150) * amount;

	return {
		exposure: Math.abs(values.exposure) < 0.08 ? 0 : Math.round(values.exposure * 20) / 20,
		contrast: settle(values.contrast, 4),
		highlights: settle(values.highlights, 4),
		shadows: settle(values.shadows, 4),
		whites: settle(values.whites, 4),
		blacks: settle(values.blacks, 4),
	};
}

/** How much of the picture is clearly skin, and how much is blown out to white. */
function makeup(colors: Colors): { skin: number; clipped: number } {
	let [skin, clipped] = [0, 0];
	for (let i = 0; i < colors.length; i += 3) {
		if (Math.min(colors[i], colors[i + 1], colors[i + 2]) > 0.985) clipped++;
		else if (isClearlySkin(oklab([colors[i], colors[i + 1], colors[i + 2]]))) skin++;
	}
	return { skin: (skin * 3) / colors.length, clipped: (clipped * 3) / colors.length };
}

/** The setting for which a rising measurement reaches the goal, or the end nearest to it. */
function solve({ low, high, goal, read }: { low: number; high: number; goal: number; read: (value: number) => number }): number {
	let [from, to] = [low, high];
	for (let i = 0; i < 9; i++) {
		const middle = (from + to) / 2;
		if (read(middle) < goal) from = middle;
		else to = middle;
	}
	return (from + to) / 2;
}

/** Whole steps, and nothing for a change nobody would see. */
const settle = (value: number, least: number): number => (Math.abs(value) < least ? 0 : Math.round(value));
