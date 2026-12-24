// Made-up pictures with a known movement, to measure the tracking against.

import { apply, compose, invert, type Similarity, similarityFrom } from "../similarity";
import type { GrayFrame, GrayImage } from "../types";

export function random(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
	};
}

/** Bell-shaped random numbers with spread 1. */
export function gaussian(next: () => number): number {
	return Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
}

/** Soft random blotches of several sizes, from 20 to 235. `grain` is the size of the smallest, in pixels. */
export function texture({
	width,
	height,
	seed,
	grain = 5,
}: {
	width: number;
	height: number;
	seed: number;
	grain?: number;
}): GrayImage {
	const next = random(seed);
	const data = new Float32Array(width * height);
	for (const [cell, strength] of [
		[grain, 0.7],
		[grain * 2.7, 1],
		[grain * 9, 1],
	]) {
		const columns = Math.ceil(width / cell) + 4;
		const knots = Float32Array.from({ length: columns * (Math.ceil(height / cell) + 4) }, () => next() - 0.5);
		const across = Array.from({ length: width }, (_, x) => cubic(x / cell - Math.floor(x / cell)));
		for (let y = 0; y < height; y++) {
			const row = Math.floor(y / cell);
			const wy = cubic(y / cell - row);
			for (let x = 0; x < width; x++) {
				const [w0, w1, w2, w3] = across[x];
				const at = row * columns + Math.floor(x / cell);
				let value = 0;
				for (let j = 0, k = at; j < 4; j++, k += columns) {
					value += wy[j] * (w0 * knots[k] + w1 * knots[k + 1] + w2 * knots[k + 2] + w3 * knots[k + 3]);
				}
				data[y * width + x] += value * strength;
			}
		}
	}
	let peak = 0;
	for (const value of data) peak = Math.max(peak, Math.abs(value));
	return { data: data.map((value) => 127.5 + (107 * value) / peak), width, height };
}

/** Weights of the four values around a position that is `t` past the second. */
function cubic(t: number): [number, number, number, number] {
	return [
		((-0.5 * t + 1) * t - 0.5) * t,
		(1.5 * t - 2.5) * t * t + 1,
		((-1.5 * t + 2) * t + 0.5) * t,
		(0.5 * t - 0.5) * t * t,
	];
}

/** Cubic interpolation, much finer than what the tracking itself uses. */
function read(data: Float32Array, width: number, height: number, x: number, y: number): number {
	const left = Math.min(width - 3, Math.max(1, Math.floor(x)));
	const top = Math.min(height - 3, Math.max(1, Math.floor(y)));
	const t = Math.min(1, Math.max(0, x - left));
	const u = Math.min(1, Math.max(0, y - top));
	const w0 = ((-0.5 * t + 1) * t - 0.5) * t;
	const w1 = (1.5 * t - 2.5) * t * t + 1;
	const w2 = ((-1.5 * t + 2) * t + 0.5) * t;
	const w3 = (0.5 * t - 0.5) * t * t;
	const at = top * width + left;
	const above = w0 * data[at - width - 1] + w1 * data[at - width] + w2 * data[at - width + 1] + w3 * data[at - width + 2];
	const here = w0 * data[at - 1] + w1 * data[at] + w2 * data[at + 1] + w3 * data[at + 2];
	const next = at + width;
	const below = w0 * data[next - 1] + w1 * data[next] + w2 * data[next + 1] + w3 * data[next + 2];
	const last = next + width;
	const further = w0 * data[last - 1] + w1 * data[last] + w2 * data[last + 1] + w3 * data[last + 2];
	return (
		((-0.5 * u + 1) * u - 0.5) * u * above +
		((1.5 * u - 2.5) * u * u + 1) * here +
		((-1.5 * u + 2) * u + 0.5) * u * below +
		(0.5 * u - 0.5) * u * u * further
	);
}

/** A flat thing in the scene. `pose` maps places on it, from its middle, to the picture. */
export interface Sprite {
	look: GrayImage;
	pose: Similarity;
	/** Part of the look to show, from the middle; everything if left out. */
	width?: number;
	height?: number;
	isRound?: boolean;
}

/** Draws sprites over each other, first one at the back. */
export function render({
	width,
	height,
	sprites,
	time,
	gain = 1,
	lift = 0,
	noise = 0,
	seed = 1,
	fps = 30,
}: {
	width: number;
	height: number;
	sprites: Sprite[];
	time: number;
	gain?: number;
	lift?: number;
	noise?: number;
	seed?: number;
	fps?: number;
}): GrayFrame {
	const gray = new Float32Array(width * height);
	for (const { look, pose, width: across = look.width - 6, height: down = look.height - 6, isRound } of sprites) {
		const back = invert(pose);
		const halfX = across / 2;
		const halfY = down / 2;
		const corners = [-halfX, halfX].flatMap((x) => [-halfY, halfY].map((y) => apply(pose, x, y)));
		const left = Math.max(0, Math.floor(Math.min(...corners.map(({ x }) => x))));
		const right = Math.min(width - 1, Math.ceil(Math.max(...corners.map(({ x }) => x))));
		const top = Math.max(0, Math.floor(Math.min(...corners.map(({ y }) => y))));
		const bottom = Math.min(height - 1, Math.ceil(Math.max(...corners.map(({ y }) => y))));
		const cx = (look.width - 1) / 2;
		const cy = (look.height - 1) / 2;
		for (let y = top; y <= bottom; y++) {
			for (let x = left; x <= right; x++) {
				const px = back.a * x - back.b * y + back.tx;
				const py = back.b * x + back.a * y + back.ty;
				if (Math.abs(px) > halfX || Math.abs(py) > halfY) continue;
				if (isRound && (px / halfX) ** 2 + (py / halfY) ** 2 > 1) continue;
				gray[y * width + x] = read(look.data, look.width, look.height, px + cx, py + cy);
			}
		}
	}
	const next = random(seed);
	for (let i = 0; i < gray.length; i++) {
		const value = gray[i] * gain + lift + (noise > 0 ? noise * gaussian(next) : 0);
		// Video has whole numbers from 0 to 255.
		gray[i] = Math.min(255, Math.max(0, Math.round(value)));
	}
	return { time, duration: 1 / fps, gray, width, height };
}

/** A world seen by a camera: `view` says how the content sits compared with the middle of the picture. */
export function centred({ width, height, view }: { width: number; height: number; view: Similarity }): Similarity {
	return compose({
		first: view,
		second: similarityFrom({ scale: 1, degrees: 0, tx: (width - 1) / 2, ty: (height - 1) / 2 }),
	});
}
