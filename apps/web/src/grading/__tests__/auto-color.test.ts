import { describe, expect, test } from "bun:test";
import { deltaE, hueOf, oklab, type Rgb } from "../color-math";
import { type AutoValues, solveAutoColor } from "../auto-color";
import { basicMap, type ColorMap } from "../grade-math";
import { collectColors, type ColorFrame, pictureArea } from "../samples";
import { changed, drawPatches, hex, ROOM, underLight } from "./pictures";

const auto = (...frames: ColorFrame[]) => solveAutoColor({ colors: collectColors({ frames }) });
const biggest = (values: AutoValues) => Math.max(...Object.entries(values).map(([key, value]) => Math.abs(value) * (key === "exposure" ? 40 : 1)));

/** The mean colour difference (CIEDE2000) between two pictures. */
function difference(a: ColorFrame, b: ColorFrame): number {
	let [sum, count] = [0, 0];
	for (let at = 0; at < a.rgba.length; at += 4 * 13, count++) {
		const at01 = ({ rgba }: ColorFrame): Rgb => [rgba[at] / 255, rgba[at + 1] / 255, rgba[at + 2] / 255];
		sum += deltaE(at01(a), at01(b));
	}
	return sum / count;
}

describe("white balance", () => {
	const casts: Array<[string, Rgb, number]> = [
		["warm light", [1.12, 1, 0.85], 1],
		["cool shade", [0.85, 1, 1.15], 1.2],
		["green tubes", [0.93, 1.05, 0.93], 1],
		["a strong lamp", [1.25, 1, 0.65], 4.5],
	];
	for (const [name, light, most] of casts) {
		test(`${name} comes out as plain light`, () => {
			const filmed = changed(ROOM, underLight(light));
			const fixed = changed(filmed, basicMap(auto(filmed)));
			expect(difference(filmed, ROOM)).toBeGreaterThan(3);
			expect(difference(fixed, ROOM)).toBeLessThan(most);
		});
	}

	test("the light of a bulb is made much weaker, never overdone", () => {
		const filmed = changed(ROOM, underLight([1.4, 1, 0.5]));
		const values = auto(filmed);
		expect(values.temperature).toBeLessThan(-50);
		expect(values.temperature).toBeGreaterThanOrEqual(-80);
		expect(difference(changed(filmed, basicMap(values)), ROOM)).toBeLessThan(difference(filmed, ROOM) * 0.7);
	});

	test("skin of every shade stays skin, also when it fills the picture", () => {
		for (const skin of ["#f3e7db", "#eadaba", "#d7bd96", "#c29682", "#a07e56", "#825c43", "#604134", "#3a312a"]) {
			const face = drawPatches({ patches: [{ color: skin, share: 70 }, { color: "#1c1512", share: 15 }, { color: "#b5535a", share: 4 }, { color: "#7a7a7a", share: 11 }] });
			const values = auto(face);
			const color = hex(skin);
			const before = oklab(color);
			basicMap({ temperature: values.temperature, tint: values.tint })(color);
			const after = oklab(color);
			expect(Math.abs(hueOf(after[1], after[2]) - hueOf(before[1], before[2]))).toBeLessThan(12);
			expect(Math.hypot(after[1], after[2])).toBeGreaterThan(Math.hypot(before[1], before[2]) * 0.6);
		}
	});

	test("green forest, blue sea and one blue wall aren't mistaken for coloured light", () => {
		const forest = drawPatches({ patches: [{ color: "#3f5a2a", share: 40 }, { color: "#6a8a3c", share: 30 }, { color: "#2a2f1c", share: 20 }, { color: "#8a7a50", share: 10 }] });
		const sea = drawPatches({ patches: [{ color: "#2a6f9a", share: 40 }, { color: "#7ab8dc", share: 40 }, { color: "#cfe6f2", share: 15 }, { color: "#1d3f55", share: 5 }] });
		const wall = drawPatches({ patches: [{ color: "#0078d7", share: 1 }] });
		for (const picture of [forest, sea, wall]) {
			const { temperature, tint } = auto(picture);
			expect(Math.abs(temperature)).toBeLessThan(8);
			expect(Math.abs(tint)).toBeLessThan(8);
		}
	});
});

describe("light and contrast", () => {
	test("a good picture stays as it is", () => {
		expect(biggest(auto(ROOM))).toBeLessThan(6);
	});

	test("a dark picture gets light back", () => {
		const filmed = changed(ROOM, underLight([0.35, 0.35, 0.35]));
		const values = auto(filmed);
		expect(values.exposure).toBeGreaterThan(0.7);
		expect(difference(changed(filmed, basicMap(values)), ROOM)).toBeLessThan(difference(filmed, ROOM) * 0.6);
	});

	test("grey, washed out footage gets depth", () => {
		const flat = changed(ROOM, (color) => { for (let i = 0; i < 3; i++) color[i] = 0.2 + color[i] * 0.55; });
		const values = auto(flat);
		expect(values.contrast).toBeGreaterThan(15);
		expect(values.blacks).toBeLessThan(-10);
		expect(values.exposure).toBe(0);
	});

	test("bright parts aren't burned out for the sake of a dark rest", () => {
		const window = drawPatches({ patches: [{ color: "#2c2a28", share: 70 }, { color: "#f4f6f8", share: 15, falloff: 0.1 }, { color: "#5a5048", share: 15 }] });
		expect(auto(window).exposure).toBeLessThan(0.6);
	});

	test("night, dusk and a low sun are left nearly alone", () => {
		const night = drawPatches({ patches: [{ color: "#07080c", share: 60 }, { color: "#1a1c26", share: 25 }, { color: "#e8c890", share: 3 }, { color: "#30201a", share: 10 }, { color: "#fff2d0", share: 2 }] });
		const dusk = drawPatches({ patches: [{ color: "#1c2a4a", share: 50 }, { color: "#2f4470", share: 30 }, { color: "#0c1220", share: 20 }] });
		const sun = drawPatches({ patches: [{ color: "#ffb45a", share: 15 }, { color: "#f08040", share: 20 }, { color: "#c05a50", share: 15 }, { color: "#5a4560", share: 15 }, { color: "#181418", share: 35 }] });
		for (const picture of [night, dusk, sun]) {
			const values = auto(picture);
			expect(Math.abs(values.temperature)).toBeLessThan(6);
			expect(values.exposure).toBeLessThanOrEqual(0.35);
			expect(biggest(values)).toBeLessThan(15);
		}
	});

	test("what later colour tools do is counted in", () => {
		const darker: ColorMap = (color) => { for (let i = 0; i < 3; i++) color[i] *= 0.6; };
		const colors = collectColors({ frames: [ROOM] });
		expect(solveAutoColor({ colors, after: darker }).exposure).toBeGreaterThan(solveAutoColor({ colors }).exposure + 0.3);
	});
});

describe("which colours count", () => {
	const barred = (bar: number, value = 2): ColorFrame => {
		const rgba = Float32Array.from(ROOM.rgba);
		for (let y = 0; y < ROOM.height; y++) {
			if (y >= bar && y < ROOM.height - bar) continue;
			for (let x = 0; x < ROOM.width; x++) rgba.fill(value, (y * ROOM.width + x) * 4, (y * ROOM.width + x) * 4 + 3);
		}
		return { ...ROOM, rgba };
	};

	test("black bars are found and left out", () => {
		const { top, bottom, left, right } = pictureArea([barred(12), barred(12, 8)]);
		expect([top, bottom, left, right]).toEqual([13, 77, 0, 160]);
		const withBars = auto(barred(12));
		const without = auto(ROOM);
		expect(Math.abs(withBars.exposure - without.exposure)).toBeLessThanOrEqual(0.15);
		expect(Math.abs(withBars.contrast - without.contrast)).toBeLessThanOrEqual(6);
	});

	test("what is dark in only one frame isn't a bar", () => {
		expect(pictureArea([barred(12), ROOM]).top).toBe(0);
	});

	test("black and white frames between scenes don't count", () => {
		const blank = (value: number): ColorFrame => ({ width: 160, height: 90, rgba: new Uint8Array(160 * 90 * 4).fill(value) });
		expect(auto(ROOM, blank(0), blank(255))).toEqual(auto(ROOM));
		expect(() => auto(blank(0))).toThrow("nothing to go by");
	});

	test("the same picture always gives the same answer", () => {
		expect(auto(ROOM, ROOM)).toEqual(auto(ROOM, ROOM));
	});
});
