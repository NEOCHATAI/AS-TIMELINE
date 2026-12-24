import { describe, expect, test } from "bun:test";
import { type Rgb, oklab } from "../color-math";
import { basicMap } from "../grade-math";
import type { ColorFrame } from "../samples";
import { balanceFromSpot } from "../white-balance";
import { changed, drawPatches, drawRoom, underLight } from "./pictures";

const ROOM = drawRoom(640);

/** The grey wall of the room, in fractions. */
const WALL = { x: 0.2, y: 0.4 };
/** How colourful the wall is there, noise evened out. */
const chromaAt = ({ width, height, rgba }: ColorFrame, { x, y }: { x: number; y: number }) => {
	const sum: Rgb = [0, 0, 0];
	for (let dy = -3; dy <= 3; dy++) {
		for (let dx = -3; dx <= 3; dx++) {
			const at = ((Math.floor(y * height) + dy) * width + Math.floor(x * width) + dx) * 4;
			for (let c = 0; c < 3; c++) sum[c] += rgba[at + c] / 255 / 49;
		}
	}
	const [, a, b] = oklab(sum);
	return Math.hypot(a, b);
};

describe("picking a grey spot", () => {
	test("makes that spot grey under any light the sliders reach", () => {
		for (const light of [[1.15, 1, 0.8], [0.8, 1, 1.2], [1.06, 0.92, 1.06], [0.94, 1.08, 0.9]] as Rgb[]) {
			const filmed = changed(ROOM, underLight(light));
			const balance = balanceFromSpot({ frame: filmed, at: WALL });
			expect(chromaAt(filmed, WALL)).toBeGreaterThan(0.014);
			expect(chromaAt(changed(filmed, basicMap(balance)), WALL)).toBeLessThan(0.008);
		}
	});

	test("something already grey needs nothing", () => {
		const { temperature, tint } = balanceFromSpot({ frame: ROOM, at: WALL });
		expect(Math.abs(temperature)).toBeLessThanOrEqual(5);
		expect(Math.abs(tint)).toBeLessThanOrEqual(5);
	});

	test("the sliders stop at their ends for a spot that has a strong colour", () => {
		const { temperature, tint } = balanceFromSpot({ frame: drawPatches({ patches: [{ color: "#d07010", share: 1 }] }), at: { x: 0.5, y: 0.5 } });
		expect([temperature, tint]).toEqual([-100, 100]);
	});

	test("one stray pixel and the edge of something else don't count", () => {
		const frame = changed(ROOM);
		const rgba = Uint8ClampedArray.from(frame.rgba);
		const at = (144 * frame.width + 128) * 4;
		rgba.set([255, 0, 0], at);
		const clean = balanceFromSpot({ frame, at: { x: 128.5 / 640, y: 144.5 / 360 } });
		const dusty = balanceFromSpot({ frame: { ...frame, rgba }, at: { x: 128.5 / 640, y: 144.5 / 360 } });
		expect(Math.abs(dusty.temperature - clean.temperature)).toBeLessThanOrEqual(4);
	});

	test("the very corner of the picture works", () => {
		expect(() => balanceFromSpot({ frame: ROOM, at: { x: 0, y: 0 } })).not.toThrow();
		expect(() => balanceFromSpot({ frame: ROOM, at: { x: 1, y: 0.2 } })).not.toThrow("inside");
	});

	test("says what to do when a spot can't be used", () => {
		const white = drawPatches({ patches: [{ color: "#ffffff", share: 1, falloff: 0 }] });
		const black = drawPatches({ patches: [{ color: "#020202", share: 1 }] });
		expect(() => balanceFromSpot({ frame: white, at: { x: 0.5, y: 0.5 } })).toThrow("too bright");
		expect(() => balanceFromSpot({ frame: black, at: { x: 0.5, y: 0.5 } })).toThrow("too dark");
		expect(() => balanceFromSpot({ frame: ROOM, at: { x: 1.2, y: 0.5 } })).toThrow("inside");
	});

	test("colour tools that run before it are counted in", () => {
		const { temperature } = balanceFromSpot({ frame: ROOM, at: WALL, map: underLight([1.15, 1, 0.8]) });
		expect(temperature).toBeLessThan(-30);
	});
});
