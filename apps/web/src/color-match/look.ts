// The look of a picture in a few numbers: how light its shades are, which colour
// its shadows, midtones and highlights lean towards, and how colourful it is.
// All in Oklab, where equal steps look equal.

import { oklab, type Rgb } from "@/grading/color-math";
import { type Colors, percentile } from "@/grading/samples";
import { skinLikenessOfLab } from "@/skin/skin-model";

/** Shares of the picture darker than the lightness that is compared. */
export const SHADES = [0.02, 0.1, 0.25, 0.5, 0.75, 0.9, 0.98] as const;
/** The darkest, middle and brightest part of the picture, by share. They blend over a sixth of it. */
const ZONES = [
	[0, 0.3],
	[0.3, 0.7],
	[0.7, 1],
] as const;
const BLEND = 1 / 12;

export interface Look {
	/** Lightness at each of the SHADES. */
	shades: number[];
	/** Per zone, how far it leans to red (a) and yellow (b). */
	leans: Array<[number, number]>;
	/** How far colours lie from the lean of their zone, on average, per zone. */
	colorful: number[];
	/** Mean colour of the skin in it, if there is any to speak of. */
	skin: Rgb | null;
	/** Share that is burned out or pure black. */
	lost: number;
}

/** Which of the colours are clearly skin. */
export function findSkin(colors: Colors): number[] {
	const found: number[] = [];
	for (let i = 0; i < colors.length; i += 3) {
		const lab = oklab([colors[i], colors[i + 1], colors[i + 2]]);
		if (Math.hypot(lab[1], lab[2]) > 0.03 && lab[0] > 0.3 && skinLikenessOfLab(lab, { spread: -8 }) > 0.8) found.push(i / 3);
	}
	return found;
}

export function lookOf({ colors, skin = findSkin(colors) }: { colors: Colors; skin?: readonly number[] }): Look {
	const count = colors.length / 3;
	const labs = new Float32Array(colors.length);
	const color: Rgb = [0, 0, 0];
	let lost = 0;
	for (let i = 0; i < colors.length; i += 3) {
		for (let c = 0; c < 3; c++) color[c] = Math.min(1, colors[i + c]);
		if (Math.max(...color) > 0.995 || Math.max(...color) < 0.012) lost++;
		labs.set(oklab(color), i);
	}
	const order = new Uint32Array(count).map((_, i) => i).sort((a, b) => labs[a * 3] - labs[b * 3]);
	const sorted = new Float32Array(count).map((_, rank) => labs[order[rank] * 3]);

	const leans: Look["leans"] = [];
	const colorful: number[] = [];
	for (const [from, to] of ZONES) {
		const weightAt = (share: number) => {
			const rise = from === 0 ? 1 : (share - from) / BLEND / 2 + 0.5;
			const fall = to === 1 ? 1 : (to - share) / BLEND / 2 + 0.5;
			return Math.max(0, Math.min(1, rise, fall));
		};
		let [sum, a, b] = [0, 0, 0];
		for (let rank = 0; rank < count; rank++) {
			const weight = weightAt((rank + 0.5) / count);
			const at = order[rank] * 3;
			sum += weight;
			a += weight * labs[at + 1];
			b += weight * labs[at + 2];
		}
		a /= sum;
		b /= sum;
		let away = 0;
		for (let rank = 0; rank < count; rank++) {
			const at = order[rank] * 3;
			away += weightAt((rank + 0.5) / count) * Math.hypot(labs[at + 1] - a, labs[at + 2] - b);
		}
		leans.push([a, b]);
		colorful.push(away / sum);
	}

	let face: Rgb | null = null;
	if (skin.length > count * 0.02) {
		face = [0, 0, 0];
		for (const index of skin) for (let c = 0; c < 3; c++) face[c] += labs[index * 3 + c] / skin.length;
	}
	return { shades: SHADES.map((share) => percentile(sorted, share)), leans, colorful, skin: face, lost: lost / count };
}
