import { describe, expect, test } from "bun:test";
import { decodeLut, encodeLut, identityLut, lutName, lutToRgba, parseCube } from "../cube-lut";

const cubeText = (size: number, map: (r: number, g: number, b: number) => number[]) => {
	const lines = [`TITLE "Test look"`, `# a comment`, `LUT_3D_SIZE ${size}`];
	for (let b = 0; b < size; b++)
		for (let g = 0; g < size; g++)
			for (let r = 0; r < size; r++)
				lines.push(map(r / (size - 1), g / (size - 1), b / (size - 1)).join(" "));
	return lines.join("\r\n");
};

describe("cube LUT", () => {
	test("reads a 3D cube with red changing fastest", () => {
		const lut = parseCube(cubeText(3, (r, g, b) => [b, g, r]));
		expect(lut.name).toBe("Test look");
		expect(lut.size).toBe(3);
		// The second entry is r=0.5,g=0,b=0; this table swaps red and blue.
		expect([...lut.rgb.slice(3, 6)]).toEqual([0, 0, 0.5]);
	});

	test("survives being saved in a project", () => {
		const lut = parseCube(cubeText(5, (r, g, b) => [1 - r, g * 0.5, b]));
		const text = encodeLut(lut);
		expect(lutName(text)).toBe("Test look");
		const back = decodeLut(text);
		expect(back?.size).toBe(5);
		for (let i = 0; i < lut.rgb.length; i++) {
			expect(back?.rgb[i]).toBeCloseTo(lut.rgb[i], 2);
		}
	});

	test("a big cube is shrunk to 33 steps and still matches", () => {
		const lut = parseCube(cubeText(65, (r, g, b) => [r * r, g, 1 - b]));
		expect(lut.size).toBe(33);
		// Half red: 0.5^2 = 0.25 (33 steps put 0.5 exactly on step 16).
		const index = ((0 * 33 + 0) * 33 + 16) * 3;
		expect(lut.rgb[index]).toBeCloseTo(0.25, 2);
		expect(lut.rgb[index + 2]).toBeCloseTo(1, 2);
	});

	test("a 1D table becomes a cube where each channel looks itself up", () => {
		const text = ["LUT_1D_SIZE 2", "0 0 0", "0.5 1 0.25"].join("\n");
		const lut = parseCube(text);
		const last = lut.rgb.length - 3;
		expect([...lut.rgb.slice(last, last + 3)]).toEqual([0.5, 1, 0.25]);
	});

	test("a different input range is mapped onto 0..1", () => {
		const text = [
			"LUT_3D_SIZE 2",
			"DOMAIN_MIN 0 0 0",
			"DOMAIN_MAX 0.5 0.5 0.5",
			...Array.from({ length: 8 }, (_, i) => `${i & 1} ${(i >> 1) & 1} ${(i >> 2) & 1}`),
		].join("\n");
		const lut = parseCube(text);
		// Anything above 0.5 in the input is past the table, so it keeps the last entry.
		const last = lut.rgb.length - 3;
		expect([...lut.rgb.slice(last, last + 3)]).toEqual([1, 1, 1]);
	});

	test("explains what is wrong with a bad file", () => {
		expect(() => parseCube("hello")).toThrow(/doesn't look like a .cube/);
		expect(() => parseCube("LUT_3D_SIZE 3\n0 0 0")).toThrow(/should have 27 colours/);
		expect(decodeLut("cube1:2:Name:AAAA")).toBeNull();
		expect(decodeLut("garbage")).toBeNull();
	});

	test("the identity cube is the identity", () => {
		const data = lutToRgba(identityLut(3));
		expect(data[4 * 4]).toBeCloseTo(0.5, 6);
		expect(data.length).toBe(27 * 4);
	});
});
