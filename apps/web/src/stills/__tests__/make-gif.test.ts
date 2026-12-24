import { describe, expect, test } from "bun:test";
import { at, emptyTracks, openProject } from "@/range/__tests__/open-project";
import type { MediaTime } from "@/wasm";
import { exportGif, saveFrame } from "../actions";
import { CancelledError, makeGif } from "../gif/make-gif";
import { gifSize } from "../gif/settings";
import { readGif } from "./read-gif";

const size = { width: 20, height: 10 };
const filled = (value: number) => new Uint8ClampedArray(size.width * size.height * 4).fill(value);

async function run({ start = 0, end, fps, signal }: { start?: number; end: number; fps: number; signal?: AbortSignal }) {
	const times: number[] = [];
	const progress: number[] = [];
	const parts: Uint8Array[] = [];
	await makeGif({
		size,
		range: { start: at(start), end: at(end) },
		fps,
		draw: async (time: MediaTime) => {
			times.push(time / at(1));
			return filled(times.length * 20);
		},
		write: (part) => void parts.push(part),
		onProgress: (value) => progress.push(value),
		signal,
	});
	return { times, progress, gif: readGif(Buffer.concat(parts)) };
}

describe("making a GIF in the worker", () => {
	test("takes evenly spaced pictures from the range, and lasts as long as it", async () => {
		const { times, progress, gif } = await run({ start: 2, end: 3, fps: 10 });
		expect(times.map((time) => Math.round(time * 100) / 100)).toEqual([2, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9]);
		expect(gif.frames.map(({ pixels }) => pixels[0])).toEqual([20, 40, 60, 80, 100, 120, 140, 160, 180, 200]);
		expect(gif.frames.reduce((total, { delay }) => total + delay, 0)).toBe(100);
		expect(progress.at(-1)).toBe(1);
		expect(progress).toEqual([...progress].sort((a, b) => a - b));
	});

	test("rates that don't fit in hundredths don't drift", async () => {
		const { gif } = await run({ end: 0.8, fps: 15 });
		expect(gif.frames.map(({ delay }) => delay)).toEqual([7, 6, 7, 7, 6, 7, 7, 6, 7, 7, 6, 7]);
		expect(gif.frames.reduce((total, { delay }) => total + delay, 0)).toBe(80);
	});

	test("a part shorter than one picture still gives one", async () => {
		expect((await run({ end: 0.01, fps: 10 })).gif.frames).toHaveLength(1);
	});

	test("stops when asked to", async () => {
		const controller = new AbortController();
		controller.abort();
		await expect(run({ end: 5, fps: 10, signal: controller.signal })).rejects.toBeInstanceOf(CancelledError);
	});

	test("passes on what goes wrong while saving", async () => {
		const failing = makeGif({
			size,
			range: { start: at(0), end: at(2) },
			fps: 10,
			draw: async () => filled(Math.floor(Math.random() * 255)),
			write: () => {
				throw new Error("The disk is full.");
			},
		});
		await expect(failing).rejects.toThrow("The disk is full.");
	});
});

test("the size keeps the shape and never grows", () => {
	expect(gifSize({ canvas: { width: 1920, height: 1080 }, width: 480 })).toEqual({ width: 480, height: 270 });
	expect(gifSize({ canvas: { width: 1080, height: 1920 }, width: 480 })).toEqual({ width: 480, height: 853 });
	expect(gifSize({ canvas: { width: 400, height: 300 }, width: 800 })).toEqual({ width: 400, height: 300 });
	expect(gifSize({ canvas: { width: 2160, height: 3840 }, width: 2160 })).toEqual({ width: 1125, height: 2000 });
});

test("what can't work is said before anything is saved", async () => {
	const empty = openProject();
	await expect(saveFrame({ editor: empty })).rejects.toThrow("Add something");
	await expect(exportGif({ editor: empty, width: 480, fps: 10 })).rejects.toThrow("Add something");
	const element = { id: "t", type: "text" as const, name: "t", startTime: at(0), duration: at(2), trimStart: at(0), trimEnd: at(0), params: {} };
	const editor = openProject({ tracks: { ...emptyTracks, overlay: [{ id: "x", name: "x", type: "text", hidden: false, elements: [element] }] } });
	await expect(exportGif({ editor, width: 480, fps: 200 })).rejects.toThrow("between 1 and 50");
	await expect(exportGif({ editor, width: 480, fps: 10, range: { start: at(3), end: at(4) } })).rejects.toThrow("nothing in that part");
});
