// Which colour the light in a picture has, by vote. Each colour that isn't too
// dark or like skin names the light under which something grey would look like
// that. The light that most shades of dark, middle and bright agree on wins, and
// plain white light has a head start. Votes are counted in logarithms, where
// light of another colour moves every vote by the same distance.

import { luma, type Rgb, smoothstep, toLinear } from "./color-math";
import type { Colors } from "./samples";
import { skinLikeness } from "@/skin/skin-model";

// The votes lie on a grid: from blue to orange light, and from pink to green.
const STEP = 0.02;
const REACH = { warm: 0.9, green: 0.36 } as const;
const ACROSS = Math.round((REACH.warm * 2) / STEP) + 1;
const DOWN = Math.round((REACH.green * 2) / STEP) + 1;
/** Shades of brightness that vote separately, so one large wall can't win alone. */
const BANDS = [0.06, 0.22, 0.4, 0.58, 0.78] as const;

export interface Light {
	warm: number;
	green: number;
}

export interface LightVote {
	light: Light;
	/** How much agrees on it. Above about 0.009 it's beyond doubt, below 0.0025 it's a guess. */
	support: number;
	/** The same for plain white light. */
	whiteSupport: number;
	/** Share of the picture that is clearly blue. */
	blue: number;
}

/** Null when the picture has too little that can vote. */
export function findLight(colors: Colors): LightVote | null {
	const votes = BANDS.map(() => new Float32Array(ACROSS * DOWN));
	const color: Rgb = [0, 0, 0];
	let counted = 0;
	let blue = 0;
	for (let i = 0; i < colors.length; i += 3) {
		color[0] = colors[i];
		color[1] = colors[i + 1];
		color[2] = colors[i + 2];
		const brightness = luma(...color);
		if (brightness < BANDS[0] || Math.min(...color) > 0.98) continue;
		counted++;
		const [red, green, sky] = color.map((value) => Math.log(Math.max(1e-4, toLinear(value))));
		const light: Light = { warm: (red - sky) / 2, green: green - (red + sky) / 2 };
		if (light.warm < -0.4) blue++;
		if (Math.abs(light.warm) > REACH.warm || Math.abs(light.green) > REACH.green) continue;
		// A clipped channel hides part of what the light was.
		let weight = Math.max(...color) > 0.985 ? 0.35 : 1;
		// Skin is orange with some pink in it. Lamps are orange with some green.
		weight *= 1 - 0.9 * skinLikeness(color) * smoothstep(0.15, 0.3, light.warm) * (1 - smoothstep(-0.07, 0.01, light.green));
		votes[BANDS.findLastIndex((edge) => brightness >= edge)][cellOf(light)] += weight;
	}
	if (counted < colors.length / 3 / 50) return null;

	const total = new Float32Array(ACROSS * DOWN);
	const support = new Float32Array(ACROSS * DOWN);
	for (const band of votes) {
		const soft = blurred(band);
		for (let i = 0; i < total.length; i++) {
			const share = soft[i] / counted;
			total[i] += Math.log1p(share / 0.0005);
			support[i] += Math.min(share, 0.008);
		}
	}
	let best = { at: cellOf({ warm: 0, green: 0 }), score: 0 };
	for (let i = 0; i < total.length; i++) {
		const { warm, green } = lightOf(i);
		// Lamps and shade differ from orange to blue. Pink and green light is rare.
		const score = total[i] * Math.exp(-((warm / 0.42) ** 2) / 2 - ((green - 0.12 * warm) / 0.13) ** 2 / 2);
		if (score > best.score) best = { at: i, score };
	}
	const light = centreOf({ votes: total, at: best.at });
	return { light, support: support[best.at], whiteSupport: support[cellOf({ warm: 0, green: 0 })], blue: blue / counted };
}

/** The gains of light like this, for red, green and blue in linear light. */
export const gainsOf = ({ warm, green }: Light): Rgb => [Math.exp(warm - green), 1, Math.exp(-warm - green)];

const cellOf = ({ warm, green }: Light): number => Math.round((green + REACH.green) / STEP) * ACROSS + Math.round((warm + REACH.warm) / STEP);
const lightOf = (cell: number): Light => ({ warm: (cell % ACROSS) * STEP - REACH.warm, green: Math.floor(cell / ACROSS) * STEP - REACH.green });

/** Close votes are one vote: noise and shading spread them. */
function blurred(votes: Float32Array): Float32Array {
	const weights = [0.06, 0.24, 0.4, 0.24, 0.06];
	const pass = (from: Float32Array, stride: number) => {
		const out = new Float32Array(from.length);
		for (let i = 0; i < from.length; i++) {
			if (from[i] === 0) continue;
			for (let k = -2; k <= 2; k++) {
				const to = i + k * stride;
				const isInside = stride === 1 ? Math.floor(to / ACROSS) === Math.floor(i / ACROSS) : to >= 0 && to < from.length;
				if (isInside) out[to] += from[i] * weights[k + 2];
			}
		}
		return out;
	};
	return pass(pass(votes, 1), ACROSS);
}

/** Between the steps of the grid: the balance point of the votes around the winner. */
function centreOf({ votes, at }: { votes: Float32Array; at: number }): Light {
	const [x, y] = [at % ACROSS, Math.floor(at / ACROSS)];
	let [sum, sumX, sumY] = [0, 0, 0];
	for (let dy = -2; dy <= 2; dy++) {
		for (let dx = -2; dx <= 2; dx++) {
			const [nx, ny] = [x + dx, y + dy];
			if (nx < 0 || ny < 0 || nx >= ACROSS || ny >= DOWN) continue;
			const weight = votes[ny * ACROSS + nx] ** 2;
			sum += weight;
			sumX += weight * nx;
			sumY += weight * ny;
		}
	}
	if (sum === 0) return { warm: 0, green: 0 };
	return { warm: (sumX / sum) * STEP - REACH.warm, green: (sumY / sum) * STEP - REACH.green };
}
