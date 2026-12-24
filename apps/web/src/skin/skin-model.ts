// Which colours can be skin. In Oklab every skin tone, from very light to very
// dark, lies in one narrow band of hue; what changes between people is how light
// it is and how much colour it has. So the test looks at hue, asks for a little
// colour but not too much, and leaves lightness nearly free. Checked against the
// Monk Skin Tone scale and other published values in __tests__.
//
// Wood, sand and warm walls share these colours. Colour alone can't tell them
// apart, so whoever uses this has to be gentle with what it finds.

import { hueOf, oklab, type Rgb, smoothstep } from "@/grading/color-math";

/** Degrees of Oklab hue where skin begins and ends, each with a soft edge. Lips lie just below the first. */
const HUE = { from: [20, 36], to: [88, 104] } as const;
/** Less colour than this is grey, more is paint. */
const CHROMA = { from: [0.003, 0.012], to: [0.115, 0.15] } as const;
const LIGHTNESS = { from: [0.1, 0.18], to: [0.975, 1] } as const;

export interface SkinRange {
	/** Degrees to move the band: below zero towards pink, above towards yellow. */
	shift?: number;
	/** Degrees to widen (above zero) or narrow the band at both ends. */
	spread?: number;
}

/** 0 (can't be skin) to 1. */
export function skinLikeness(color: Readonly<Rgb>, range: SkinRange = {}): number {
	return skinLikenessOfLab(oklab(color), range);
}

export function skinLikenessOfLab([lightness, a, b]: Readonly<Rgb>, { shift = 0, spread = 0 }: SkinRange = {}): number {
	const chroma = Math.hypot(a, b);
	// Turned so that the opposite of skin is where the circle closes.
	const hue = ((hueOf(a, b) + 120) % 360) - 120;
	return (
		smoothstep(HUE.from[0] + shift - spread, HUE.from[1] + shift - spread, hue) *
		(1 - smoothstep(HUE.to[0] + shift + spread, HUE.to[1] + shift + spread, hue)) *
		smoothstep(CHROMA.from[0], CHROMA.from[1], chroma) *
		(1 - smoothstep(CHROMA.to[0], CHROMA.to[1], chroma)) *
		smoothstep(LIGHTNESS.from[0], LIGHTNESS.from[1], lightness) *
		(1 - smoothstep(LIGHTNESS.to[0], LIGHTNESS.to[1], lightness))
	);
}

const glsl = (value: number) => (Number.isInteger(value) ? `${value}.0` : String(value));
const edges = ([low, high]: readonly [number, number], move = "") => `${glsl(low)}${move}, ${glsl(high)}${move}`;

/** The same test for shaders: `skinLikeness(rgb, shift, spread)`. */
export const SKIN_GLSL = `
float skinLikeness(vec3 rgb, float shift, float spread) {
	vec3 lin = srgb2lin(rgb);
	vec3 lms = pow(vec3(
		dot(lin, vec3(0.4122214708, 0.5363325363, 0.0514459929)),
		dot(lin, vec3(0.2119034982, 0.6806995451, 0.1073969566)),
		dot(lin, vec3(0.0883024619, 0.2817188376, 0.6299787005))
	), vec3(1.0 / 3.0));
	float lightness = dot(lms, vec3(0.2104542553, 0.7936177850, -0.0040720468));
	vec2 ab = vec2(
		dot(lms, vec3(1.9779984951, -2.4285922050, 0.4505937099)),
		dot(lms, vec3(0.0259040371, 0.7827717662, -0.8086757660))
	);
	float chroma = length(ab);
	// atan has no answer for pure grey.
	float hue = chroma < 0.0001 ? -120.0 : mod(degrees(atan(ab.y, ab.x)) + 480.0, 360.0) - 120.0;
	return smoothstep(${edges(HUE.from, " + shift - spread")}, hue)
		* (1.0 - smoothstep(${edges(HUE.to, " + shift + spread")}, hue))
		* smoothstep(${edges(CHROMA.from)}, chroma)
		* (1.0 - smoothstep(${edges(CHROMA.to)}, chroma))
		* smoothstep(${edges(LIGHTNESS.from)}, lightness)
		* (1.0 - smoothstep(${edges(LIGHTNESS.to)}, lightness));
}
`;
