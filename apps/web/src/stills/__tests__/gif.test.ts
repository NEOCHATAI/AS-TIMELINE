import { describe, expect, test } from "bun:test";
import { GifWriter } from "../gif/gif-writer";
import { compress } from "../gif/lzw";
import { buildPalette, mapToPalette } from "../gif/palette";
import { decompress, readGif } from "./read-gif";

type Paint = (x: number, y: number) => [number, number, number];

function paint({ width, height, color }: { width: number; height: number; color: Paint }): Uint8ClampedArray<ArrayBuffer> {
	const pixels = new Uint8ClampedArray(width * height * 4);
	for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) pixels.set([...color(x, y), 255], (y * width + x) * 4);
	return pixels;
}

function write({ width, height, frames, step = 10 }: { width: number; height: number; frames: Uint8ClampedArray[]; step?: number }) {
	const writer = new GifWriter({ width, height });
	const parts = frames.map((pixels, index) => writer.add({ pixels, at: index * step }));
	return readGif(Buffer.concat([...parts, writer.finish({ until: frames.length * step })]));
}

/** The same "random" numbers every time. */
function dice(seed: number): () => number {
	let state = seed;
	return () => {
		state = (state * 1103515245 + 12345) & 0x7fffffff;
		return state / 0x7fffffff;
	};
}

const colorsOf = (pixels: Uint8Array | Uint8ClampedArray, step: number) => {
	const list: number[][] = [];
	for (let at = 0; at < pixels.length; at += step) list.push([pixels[at], pixels[at + 1], pixels[at + 2]]);
	return list;
};

/** Mean difference of a channel, over blocks of 8 by 8 pixels: dithering is meant to be right on average. */
function averageError({ from, to, width, height }: { from: Uint8ClampedArray; to: Uint8Array; width: number; height: number }): number {
	let total = 0;
	let blocks = 0;
	for (let y = 0; y + 8 <= height; y += 8) {
		for (let x = 0; x + 8 <= width; x += 8) {
			for (let channel = 0; channel < 3; channel++) {
				let difference = 0;
				for (let pixel = 0; pixel < 64; pixel++) {
					const at = (y + (pixel >> 3)) * width + x + (pixel & 7);
					difference += from[at * 4 + channel] - to[at * 3 + channel];
				}
				total += Math.abs(difference / 64);
				blocks++;
			}
		}
	}
	return total / blocks;
}

describe("compression", () => {
	const unpack = (stream: Uint8Array, count: number) => {
		const parts: number[] = [];
		let at = 1;
		for (; stream[at] > 0; at += stream[at] + 1) parts.push(...stream.subarray(at + 1, at + 1 + stream[at]));
		expect(at).toBe(stream.length - 1);
		return decompress({ data: Uint8Array.from(parts), minCodeSize: stream[0], count });
	};

	test("comes back the same for every code size, for runs, noise and single pixels", () => {
		const roll = dice(1);
		for (const codeSize of [2, 3, 5, 8]) {
			for (const length of [1, 2, 3, 100, 255, 5000, 70000]) {
				const noise = Uint8Array.from({ length }, () => Math.floor(roll() * (1 << codeSize)));
				const run = new Uint8Array(length).fill(1);
				const mixed = noise.map((value, index) => (index % 97 < 60 ? 2 : value));
				for (const indices of [noise, run, mixed]) {
					expect(Buffer.compare(unpack(compress({ indices, codeSize }), length), indices)).toBe(0);
				}
			}
		}
	});

	test("comes back the same at every length around the points where codes grow", () => {
		const roll = dice(7);
		const noise = Uint8Array.from({ length: 5200 }, () => Math.floor(roll() * 4));
		for (let length = 1; length < 1200; length++) {
			const indices = noise.slice(0, length);
			expect(Buffer.compare(unpack(compress({ indices, codeSize: 2 }), length), indices)).toBe(0);
		}
	});

	test("makes flat areas small", () => {
		expect(compress({ indices: new Uint8Array(100_000), codeSize: 8 }).length).toBeLessThan(1000);
	});
});

describe("colours", () => {
	test("up to 255 colours are kept exactly, without a pattern", () => {
		const pixels = paint({ width: 17, height: 15, color: (x, y) => [x * 15, y * 17, (x + y) * 8] });
		const palette = buildPalette({ pixels, size: 255 });
		expect(palette.spacing).toBe(0);
		const indices = mapToPalette({ pixels, width: 17, palette });
		const seen = [...indices].map((index) => [...palette.colors.subarray(index * 3, index * 3 + 3)]);
		expect(seen).toEqual(colorsOf(pixels, 4));
	});

	test("a small bright spot keeps its colour next to a big gradient", () => {
		const pixels = paint({ width: 128, height: 128, color: (x, y) => (x > 120 && y > 120 ? [255, 0, 60] : [x, x, y]) });
		const { colors } = buildPalette({ pixels, size: 32 });
		expect(colors.length).toBe(96);
		expect(colorsOf(colors, 3).some(([r, g, b]) => r > 245 && g < 10 && Math.abs(b - 60) < 10)).toBe(true);
	});

	test("one colour, and no pixels at all, are fine", () => {
		expect([...buildPalette({ pixels: paint({ width: 4, height: 4, color: () => [9, 8, 7] }), size: 255 }).colors]).toEqual([9, 8, 7]);
		expect(buildPalette({ pixels: new Uint8ClampedArray(64), isUsed: new Uint8Array(16), size: 255 }).colors.length).toBe(3);
	});
});

describe("a GIF", () => {
	test("reads back with its size, times, loop and exact colours", () => {
		const [width, height] = [300, 3];
		const frames = [0, 1, 2].map((shift) => paint({ width, height, color: (x) => (Math.floor(x / 50) % 3 === shift ? [250, 40, 10] : [0, 0, 80]) }));
		const gif = write({ width, height, frames, step: 7 });
		expect([gif.width, gif.height, gif.loops]).toEqual([300, 3, 0]);
		expect(gif.frames.map(({ delay }) => delay)).toEqual([7, 7, 7]);
		gif.frames.forEach(({ pixels }, index) => expect(colorsOf(pixels, 3)).toEqual(colorsOf(frames[index], 4)));
	});

	test("only the part that moves is written again", () => {
		const frames = [10, 14].map((left) => paint({ width: 64, height: 48, color: (x, y) => (x >= left && x < left + 6 && y >= 20 && y < 25 ? [255, 255, 255] : [30, 60, 90]) }));
		const gif = write({ width: 64, height: 48, frames });
		expect(gif.frames[1].area).toEqual([10, 20, 10, 5]);
		expect(colorsOf(gif.frames[1].pixels, 3)).toEqual(colorsOf(frames[1], 4));
	});

	test("a picture that stays makes its frame last longer, noise included", () => {
		const still = paint({ width: 16, height: 16, color: (x) => [x * 10, 100, 100] });
		const noisy = still.map((value, index) => (index % 4 === 3 ? value : value + (index % 3)));
		const other = paint({ width: 16, height: 16, color: () => [0, 0, 0] });
		const gif = write({ width: 16, height: 16, frames: [still, noisy, still, other, other] });
		expect(gif.frames.map(({ delay }) => delay)).toEqual([30, 20]);
	});

	test("a slow fade is followed instead of lost as noise", () => {
		const frames = Array.from({ length: 40 }, (_, index) => paint({ width: 8, height: 8, color: () => [index, index, index] }));
		const { pixels } = write({ width: 8, height: 8, frames }).frames.at(-1) ?? { pixels: new Uint8Array(1) };
		expect(pixels[0]).toBeGreaterThanOrEqual(36);
	});

	test("photo-like pictures come out right on average, frame after frame", () => {
		const [width, height] = [160, 96];
		const roll = dice(3);
		const frames = [0, 1, 2].map((shift) =>
			paint({ width, height, color: (x, y) => [128 + 100 * Math.sin((x + shift * 9) / 23), 128 + 90 * Math.cos(y / 17 + shift), (x + y) * 0.9 + roll() * 12] }),
		);
		const gif = write({ width, height, frames });
		gif.frames.forEach(({ pixels }, index) => expect(averageError({ from: frames[index], to: pixels, width, height })).toBeLessThan(2));
	});

	test("a picture of another size, or none at all, is refused", () => {
		const writer = new GifWriter({ width: 4, height: 4 });
		expect(() => writer.add({ pixels: new Uint8ClampedArray(4), at: 0 })).toThrow("size");
		expect(() => writer.finish({ until: 10 })).toThrow("at least one");
	});
});
