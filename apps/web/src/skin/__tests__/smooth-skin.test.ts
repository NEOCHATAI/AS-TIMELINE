import { describe, expect, test } from "bun:test";
import { registerDefaultEffects } from "@/effects/definitions";
import { type Picture, runEffect } from "@/effects/__tests__/shader-on-cpu";
import type { ParamValues } from "@/params";

registerDefaultEffects();

const SIZE = 30;
const hex = (value: string) => [1, 3, 5].map((at) => Number.parseInt(value.slice(at, at + 2), 16) / 255);
/** Uneven at the size of blotches, about 14 pixels from one to the next. */
const blotch = (x: number, y: number) => Math.sin(x * 0.45) * Math.cos(y * 0.45);
/** Pores: every other pixel. */
const pore = (x: number, y: number) => ((x + y) % 2 === 0 ? 1 : -1);

function draw(colorAt: (x: number, y: number) => number[]): Picture {
	const data = new Float32Array(SIZE * SIZE * 4);
	for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) data.set([...colorAt(x, y), 1].slice(0, 4), (y * SIZE + x) * 4);
	return { width: SIZE, height: SIZE, data };
}
const uneven = (tone: string) => {
	const color = hex(tone);
	return draw((x, y) => color.map((value) => value * (1 + 0.05 * blotch(x, y) + 0.015 * pore(x, y))));
};
/** How much of a pattern is in the picture, against its own brightness. */
function amount({ data }: Picture, pattern: (x: number, y: number) => number): number {
	let [sum, own, mean] = [0, 0, 0];
	for (let i = 0; i < SIZE * SIZE; i++) mean += data[i * 4 + 1] / (SIZE * SIZE);
	for (let y = 0; y < SIZE; y++) {
		for (let x = 0; x < SIZE; x++) {
			const value = pattern(x, y);
			sum += (data[(y * SIZE + x) * 4 + 1] - mean) * value;
			own += value * value;
		}
	}
	return sum / own / mean;
}
const smooth = (picture: Picture, params: ParamValues = {}) => runEffect({ type: "smooth-skin", params: { strength: 100, texture: 100, ...params }, picture, isCutout: true });
const furthest = (a: Picture, b: Picture) => a.data.reduce((most, value, i) => Math.max(most, Math.abs(value - b.data[i])), 0);

describe("skin", () => {
	for (const tone of ["#f7ead0", "#d7bd96", "#a07e56", "#604134", "#3a312a"]) {
		test(`${tone} loses its blotches and keeps its pores`, () => {
			const before = uneven(tone);
			const after = smooth(before);
			expect(amount(after, blotch)).toBeLessThan(amount(before, blotch) * 0.5);
			expect(amount(after, pore)).toBeGreaterThan(amount(before, pore) * 0.85);
		});
	}

	test("less texture softens the pores as well", () => {
		const before = uneven("#c29682");
		expect(amount(smooth(before, { texture: 0 }), pore)).toBeLessThan(amount(before, pore) * 0.4);
	});

	test("at strength 0 nothing changes", () => {
		const before = uneven("#c29682");
		expect(furthest(smooth(before, { strength: 0 }), before)).toBeLessThan(0.001);
	});
});

describe("everything else stays exactly as it is", () => {
	for (const [name, color] of Object.entries({ sky: "#627a9d", leaves: "#576c43", "a red shirt": "#af363c", "a grey wall": "#a0a0a0" })) {
		test(name, () => {
			const before = uneven(color);
			expect(furthest(smooth(before), before)).toBeLessThan(0.002);
		});
	}

	test("lips on a face", () => {
		const [skin, lips] = [hex("#d7a583"), hex("#a8434f")];
		const isLip = (y: number) => y >= 8 && y < 22;
		const before = draw((_, y) => (isLip(y) ? lips : skin));
		const after = smooth(before);
		const middle = (15 * SIZE + 15) * 4;
		for (let c = 0; c < 3; c++) expect(after.data[middle + c]).toBeCloseTo(before.data[middle + c], 2);
	});

	test("a dark hair across a cheek keeps its contrast", () => {
		const [skin, hair] = [hex("#d7a583"), hex("#2a1d18")];
		const before = draw((x) => (x === 15 || x === 16 ? hair : skin));
		const after = smooth(before, { texture: 0 });
		const at = (15 * SIZE + 15) * 4;
		expect(after.data[at]).toBeLessThan(hair[0] + 0.12);
		expect(after.data[at + 20]).toBeGreaterThan(skin[0] - 0.03);
	});

	test("the see-through part of a cut-out", () => {
		const skin = hex("#d7a583");
		const before = draw((x) => (x < 15 ? [...skin, 1] : [0, 0, 0, 0]));
		const after = smooth(before);
		for (let i = 3; i < after.data.length; i += 4) expect(after.data[i]).toBeCloseTo(before.data[i], 5);
		expect(after.data[(15 * SIZE + 13) * 4]).toBeCloseTo(skin[0], 2);
	});
});
