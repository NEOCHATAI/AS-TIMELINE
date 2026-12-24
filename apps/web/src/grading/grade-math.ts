// What the "Basic correction" and "Color wheels" shaders do to a colour, as
// plain functions, so a grade can be worked out without the graphics card.
// Must stay the same as effects/definitions/gpu-color.ts; a test runs both.

import { clamp, fromLinear, luma, type Rgb, smoothstep, toLinear } from "./color-math";

/** The settings of "Basic correction", in the units of its sliders. */
export interface BasicValues {
	temperature: number;
	tint: number;
	exposure: number;
	contrast: number;
	highlights: number;
	shadows: number;
	whites: number;
	blacks: number;
	saturation: number;
	vibrance: number;
}

export const NEUTRAL_BASIC: Readonly<BasicValues> = {
	temperature: 0,
	tint: 0,
	exposure: 0,
	contrast: 0,
	highlights: 0,
	shadows: 0,
	whites: 0,
	blacks: 0,
	saturation: 100,
	vibrance: 0,
};

/** Changes a colour in place. */
export type ColorMap = (color: Rgb) => void;

/** Red, green and blue are multiplied by these in linear light. */
export function whiteBalanceGains({ temperature, tint }: { temperature: number; tint: number }): Rgb {
	const [t, m] = [temperature / 100, tint / 100];
	const gains: Rgb = [1 + 0.3 * t + 0.05 * m, 1 - 0.25 * m, 1 - 0.3 * t + 0.05 * m];
	const level = luma(...gains);
	return [gains[0] / level, gains[1] / level, gains[2] / level];
}

/**
 * The temperature and tint that turn this (linear) colour grey. They can lie
 * outside what the sliders reach.
 */
export function whiteBalanceFor([r, g, b]: Readonly<Rgb>): { temperature: number; tint: number } {
	const [inR, inG, inB] = [1 / Math.max(r, 1e-6), Math.max(g, 1e-6), 1 / Math.max(b, 1e-6)];
	const ratio = (inR + inB) * inG;
	const tint = (ratio - 2) / (0.1 + 0.25 * ratio);
	const scale = inG * (1 - 0.25 * tint);
	return { temperature: ((scale * (inR - inB)) / 0.6) * 100, tint: tint * 100 };
}

export function basicMap(values: Partial<BasicValues>): ColorMap {
	const v = { ...NEUTRAL_BASIC, ...values };
	const [temperature, tint, contrast, highlights, shadows, whites, blacks, saturation, vibrance] = [
		v.temperature, v.tint, v.contrast, v.highlights, v.shadows, v.whites, v.blacks, v.saturation, v.vibrance,
	].map((value) => value / 100);
	const light = 2 ** v.exposure;
	const [gainR, gainG, gainB] = whiteBalanceGains(v).map((gain) => gain * light);
	const hasLight = Math.abs(v.exposure) > 0.0001 || Math.abs(temperature) > 0.0001 || Math.abs(tint) > 0.0001;

	return (color) => {
		let [r, g, b] = color;
		if (hasLight) {
			r = fromLinear(toLinear(r) * gainR);
			g = fromLinear(toLinear(g) * gainG);
			b = fromLinear(toLinear(b) * gainB);
		}
		const l = clamp(luma(r, g, b), 0, 1);
		const scale =
			2 ** (shadows * 0.9 * (1 - smoothstep(0, 0.55, l)) + highlights * 0.9 * smoothstep(0.45, 1, l)) *
			2 ** (whites * 0.5 * smoothstep(0.7, 1, l));
		const lift = blacks * 0.1 * (1 - smoothstep(0, 0.25, l));
		const bend = (value: number) => {
			const lit = value * scale + lift;
			const x = clamp(lit, 0, 1);
			return contrast > 0 ? lit + (x * x * (3 - 2 * x) - x) * contrast : lit + (0.5 + (x - 0.5) * 0.5 - x) * -contrast;
		};
		r = bend(r);
		g = bend(g);
		b = bend(b);
		let grey = luma(r, g, b);
		r = grey + (r - grey) * saturation;
		g = grey + (g - grey) * saturation;
		b = grey + (b - grey) * saturation;
		const most = Math.max(r, g, b);
		const colourful = (most - Math.min(r, g, b)) / (most + 0.0001);
		const boost = 1 + vibrance * (1 - colourful);
		grey = luma(r, g, b);
		// Between effects the picture keeps its headroom but never goes below black.
		color[0] = Math.max(0, grey + (r - grey) * boost);
		color[1] = Math.max(0, grey + (g - grey) * boost);
		color[2] = Math.max(0, grey + (b - grey) * boost);
	};
}

/** The settings of "Color wheels", in the units of its sliders. */
export interface WheelValues {
	shHue: number;
	shAmt: number;
	shLvl: number;
	mdHue: number;
	mdAmt: number;
	mdLvl: number;
	hiHue: number;
	hiAmt: number;
	hiLvl: number;
}

export const NEUTRAL_WHEELS: Readonly<WheelValues> = { shHue: 0, shAmt: 0, shLvl: 0, mdHue: 0, mdAmt: 0, mdLvl: 0, hiHue: 0, hiAmt: 0, hiLvl: 0 };

/** A pure hue minus its own grey: where a wheel's handle pushes. */
function push(hue: number, amount: number): Rgb {
	const at = (((hue / 60) % 6) + 6) % 6;
	const channel = (shift: number) => clamp(Math.abs(((at + shift) % 6) - 3) - 1, 0, 1);
	const pure: Rgb = [channel(0), channel(4), channel(2)];
	const grey = (pure[0] + pure[1] + pure[2]) / 3;
	return [(pure[0] - grey) * amount, (pure[1] - grey) * amount, (pure[2] - grey) * amount];
}

/** The hue and amount whose push is closest to this one. The opposite of `push`. */
export function wheelFor([r, g, b]: Readonly<Rgb>): { hue: number; amount: number } {
	const grey = (r + g + b) / 3;
	const [x, y, z] = [r - grey, g - grey, b - grey];
	const low = Math.min(x, y, z);
	const size = Math.max(x, y, z) - low;
	if (size < 1e-6) return { hue: 0, amount: 0 };
	const [u, v, w] = [(x - low) / size, (y - low) / size, (z - low) / size];
	const hue = u === 1 ? (v >= w ? v : -w) : v === 1 ? 2 + (w >= u ? w : -u) : 4 + (u >= v ? u : -v);
	return { hue: (hue * 60 + 360) % 360, amount: size };
}

export function wheelsMap(values: Partial<WheelValues>): ColorMap {
	const v = { ...NEUTRAL_WHEELS, ...values };
	const lift = push(v.shHue, v.shAmt / 100).map((value) => value * 0.4 + (v.shLvl / 100) * 0.25);
	const power = push(v.mdHue, v.mdAmt / 100).map((value) => 1 / clamp(1 + value * 0.9 + (v.mdLvl / 100) * 0.6, 0.2, 5));
	const gain = push(v.hiHue, v.hiAmt / 100).map((value) => 1 + value * 0.8 + (v.hiLvl / 100) * 0.5);
	return (color) => {
		for (let i = 0; i < 3; i++) {
			const lifted = Math.max(0, color[i] + lift[i] * (1 - color[i]));
			color[i] = Math.max(0, lifted ** power[i] * gain[i]);
		}
	};
}
