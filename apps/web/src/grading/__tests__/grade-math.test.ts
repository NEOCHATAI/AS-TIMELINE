import { beforeAll, describe, expect, test } from "bun:test";
import { runEffect } from "@/effects/__tests__/shader-on-cpu";
import { registerDefaultEffects } from "@/effects/definitions";
import { deltaE2000, fromOklab, oklab, type Rgb, toLinear } from "../color-math";
import { basicMap, type ColorMap, wheelFor, wheelsMap, whiteBalanceFor } from "../grade-math";

beforeAll(registerDefaultEffects);

/** Colours all over the cube, the same ones every time. */
const COLOURS: Rgb[] = Array.from({ length: 125 }, (_, i) => [(i % 5) / 4, (Math.floor(i / 5) % 5) / 4, Math.floor(i / 25) / 4]);

function expectSame({ type, params, map }: { type: string; params: Record<string, number>; map: ColorMap }) {
	const data = new Float32Array(COLOURS.flatMap((colour) => [...colour, 1]));
	const drawn = runEffect({ type, params, picture: { width: COLOURS.length, height: 1, data } });
	for (const [i, colour] of COLOURS.entries()) {
		const expected: Rgb = [...colour];
		map(expected);
		for (let c = 0; c < 3; c++) expect(Math.min(1, expected[c])).toBeCloseTo(drawn.data[i * 4 + c], 5);
	}
}

describe("a grade worked out here is the grade that is drawn", () => {
	const settings: Array<Record<string, number>> = [
		{},
		{ temperature: 45, tint: -20, exposure: 0.8 },
		{ contrast: 40, highlights: -50, shadows: 60, whites: 30, blacks: -45 },
		{ contrast: -35, saturation: 140, vibrance: 50, exposure: -1.2 },
		{ temperature: -100, tint: 100, saturation: 30, vibrance: -60, blacks: 80 },
	];
	for (const [i, params] of settings.entries()) test(`basic correction ${i + 1}`, () => expectSame({ type: "grade-basic", params, map: basicMap(params) }));

	const wheels: Array<Record<string, number>> = [
		{ shHue: 215, shAmt: 40, mdHue: 35, mdAmt: 25, hiHue: 40, hiAmt: 30 },
		{ shHue: 130, shAmt: 80, shLvl: -40, mdHue: 300, mdAmt: 60, mdLvl: 50, hiHue: 5, hiAmt: 10, hiLvl: -70 },
	];
	for (const [i, params] of wheels.entries()) test(`wheels ${i + 1}`, () => expectSame({ type: "color-wheels", params, map: wheelsMap(params) }));
});

describe("white balance", () => {
	test("the temperature and tint for a colour make that colour grey", () => {
		for (const colour of [[0.6, 0.5, 0.4], [0.35, 0.42, 0.5], [0.5, 0.55, 0.5], [0.72, 0.7, 0.7]] as Rgb[]) {
			const found = whiteBalanceFor(colour.map(toLinear) as Rgb);
			const result: Rgb = [...colour];
			basicMap(found)(result);
			expect(Math.max(...result) - Math.min(...result)).toBeLessThan(0.002);
		}
	});
});

test("a wheel's hue and amount come back from its push", () => {
	const wanted: Rgb = [0.12, -0.05, -0.07];
	const { hue, amount } = wheelFor(wanted);
	const grey: Rgb = [0, 0, 0];
	wheelsMap({ shHue: hue, shAmt: amount * 100, shLvl: 100 })(grey);
	for (let i = 0; i < 3; i++) expect(grey[i]).toBeCloseTo(0.25 + 0.4 * wanted[i], 6);
});

describe("colour spaces", () => {
	test("Oklab there and back", () => {
		for (const colour of COLOURS) for (const [i, value] of fromOklab(oklab(colour)).entries()) expect(value).toBeCloseTo(colour[i], 4);
	});

	// Pairs 1, 7, 17, 20, 25 and 34 of the published CIEDE2000 test data (Sharma, Wu and Dalal, 2005).
	test("Delta E 2000 gives the published answers", () => {
		const pairs: Array<[Rgb, Rgb, number]> = [
			[[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
			[[50, 0, 0], [50, -1, 2], 2.3669],
			[[50, 2.5, 0], [73, 25, -18], 27.1492],
			[[50, 2.5, 0], [50, 3.2592, 0.335], 1],
			[[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
			[[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
		];
		for (const [a, b, expected] of pairs) expect(deltaE2000(a, b)).toBeCloseTo(expected, 3);
	});
});
