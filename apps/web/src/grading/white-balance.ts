// The white balance that makes one spot of a picture grey.

import { clamp, fromLinear, luma, type Rgb, toLinear } from "./color-math";
import { type ColorMap, whiteBalanceFor } from "./grade-math";
import type { ColorFrame } from "./samples";

/** How far around the click is looked at, as a share of the picture's longer side. */
const REACH = 0.006;

export function balanceFromSpot({
	frame,
	at,
	map,
}: {
	frame: ColorFrame;
	/** In fractions of the picture. */
	at: { x: number; y: number };
	/** Colour tools that run before the white balance. */
	map?: ColorMap | null;
}): { temperature: number; tint: number } {
	if (at.x < 0 || at.x > 1 || at.y < 0 || at.y > 1) throw new Error("Click inside the clip's picture.");
	const color = colorAround({ frame, at });
	map?.(color);
	if (Math.max(...color) > 0.985) throw new Error("That spot is too bright to tell its colour. Pick something a little darker.");
	if (luma(...color) < 0.05) throw new Error("That spot is too dark to tell its colour. Pick something brighter.");
	const { temperature, tint } = whiteBalanceFor([toLinear(color[0]), toLinear(color[1]), toLinear(color[2])]);
	return { temperature: Math.round(clamp(temperature, -100, 100)), tint: Math.round(clamp(tint, -100, 100)) };
}

/** The mean of the middle half of the colours around a spot, so noise, dust and an edge next to it don't count. */
function colorAround({ frame: { width, height, rgba }, at }: { frame: ColorFrame; at: { x: number; y: number } }): Rgb {
	const [x, y] = [Math.min(width - 1, Math.floor(at.x * width)), Math.min(height - 1, Math.floor(at.y * height))];
	const reach = Math.max(1, Math.round(Math.max(width, height) * REACH));
	const spots: Rgb[] = [];
	for (let py = Math.max(0, y - reach); py <= Math.min(height - 1, y + reach); py++) {
		for (let px = Math.max(0, x - reach); px <= Math.min(width - 1, x + reach); px++) {
			const i = (py * width + px) * 4;
			spots.push([rgba[i] / 255, rgba[i + 1] / 255, rgba[i + 2] / 255]);
		}
	}
	const middle = [0, 1, 2].map((channel) => spots.map((spot) => spot[channel]).sort((a, b) => a - b)[spots.length >> 1]);
	const distance = (spot: Rgb) => Math.abs(spot[0] - middle[0]) + Math.abs(spot[1] - middle[1]) + Math.abs(spot[2] - middle[2]);
	const near = spots.sort((a, b) => distance(a) - distance(b)).slice(0, Math.max(1, Math.ceil(spots.length / 2)));
	const mean = (channel: number) => fromLinear(near.reduce((sum, spot) => sum + toLinear(spot[channel]), 0) / near.length);
	return [mean(0), mean(1), mean(2)];
}
