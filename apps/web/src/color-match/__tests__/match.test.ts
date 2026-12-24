import { describe, expect, test } from "bun:test";
import { deltaE, oklab, type Rgb } from "@/grading/color-math";
import { basicMap, type ColorMap, NEUTRAL_BASIC, wheelsMap } from "@/grading/grade-math";
import { type ColorFrame, collectColors } from "@/grading/samples";
import { changed, drawPatches, ROOM, underLight } from "@/grading/__tests__/pictures";
import { atStrength, matchColors, NO_MATCH } from "../match";

const each = (change: (value: number) => number): ColorMap => (color) => {
	for (let i = 0; i < 3; i++) color[i] = change(color[i]);
};
const colorAt = ({ rgba }: ColorFrame, i: number): Rgb => [rgba[i] / 255, rgba[i + 1] / 255, rgba[i + 2] / 255];

/** Mean difference between two versions of one picture (CIEDE2000; about 1 is just visible side by side). */
function difference(a: ColorFrame, b: ColorFrame): number {
	let [sum, count] = [0, 0];
	for (let i = 0; i < a.rgba.length; i += 4 * 29) {
		sum += deltaE(colorAt(a, i), colorAt(b, i));
		count++;
	}
	return sum / count;
}

function match({ clip, reference }: { clip: ColorFrame; reference: ColorFrame }) {
	const grade = matchColors({ colors: collectColors({ frames: [clip] }), reference: collectColors({ frames: [reference] }) });
	return { grade, result: changed(clip, basicMap(grade.basic), wheelsMap(grade.wheels)) };
}

describe("a known change comes back out", () => {
	// Measured: warm 3.5 to 0.5, strong 7.6 to 1.1, cool 3.9 to 0.6, green 3.9 to 0.5, dark 12.5 to 1.5,
	// dark and warm 12.2 to 1.5, flat 5.3 to 1.7, dull 3.4 to 1.6, tinted shadows 3.9 to 2.2, graded 3.6 to 0.9.
	const cases: Array<{ name: string; maps: ColorMap[]; before: number; after: number }> = [
		{ name: "warm light", maps: [underLight([1.12, 1, 0.85])], before: 3, after: 1 },
		{ name: "strong lamp light", maps: [underLight([1.25, 1, 0.65])], before: 7, after: 1.8 },
		{ name: "cool light", maps: [underLight([0.85, 1, 1.15])], before: 3.4, after: 1.1 },
		{ name: "green light", maps: [underLight([0.93, 1.05, 0.93])], before: 3.4, after: 1 },
		{ name: "too dark", maps: [underLight([0.4, 0.4, 0.4])], before: 11, after: 2.2 },
		{ name: "too dark and warm", maps: [underLight([0.6, 0.45, 0.3])], before: 11, after: 2.4 },
		{ name: "flat", maps: [each((value) => 0.12 + value * 0.7)], before: 4.8, after: 2.4 },
		{ name: "dull", maps: [basicMap({ ...NEUTRAL_BASIC, saturation: 55 })], before: 3, after: 2.2 },
		{ name: "graded with more contrast", maps: [basicMap({ ...NEUTRAL_BASIC, contrast: 25, temperature: -20, exposure: 0.3 })], before: 3.2, after: 1.5 },
	];
	for (const { name, maps, before, after } of cases) {
		test(name, () => {
			const clip = changed(ROOM, ...maps);
			const { result } = match({ clip, reference: ROOM });
			expect(difference(clip, ROOM)).toBeGreaterThan(before);
			expect(difference(result, ROOM)).toBeLessThan(after);
		});
	}
});

describe("pictures that don't show the same things", () => {
	const otherView = drawPatches({
		width: 160,
		height: 90,
		seed: 5,
		patches: [
			{ color: "#1c1c1f", share: 6 },
			{ color: "#e8e8e6", share: 22 },
			{ color: "#9a9a98", share: 8 },
			{ color: "#c29682", share: 14 },
			{ color: "#3f5f8c", share: 6 },
			{ color: "#825c43", share: 12 },
			{ color: "#4a4a4c", share: 16 },
			{ color: "#c9b48a", share: 4 },
			{ color: "#576c43", share: 12 },
		],
	});

	test("another framing of the scene in lamp light comes clearly closer", () => {
		const clip = changed(otherView, underLight([1.25, 1, 0.65]));
		const { result } = match({ clip, reference: ROOM });
		expect(difference(clip, otherView)).toBeGreaterThan(7.5);
		expect(difference(result, otherView)).toBeLessThan(4);
	});

	test("skin isn't turned blue or green by a picture without people", () => {
		const sea = drawPatches({ width: 160, height: 90, seed: 9, patches: [{ color: "#2f8f96", share: 50 }, { color: "#9fd4dc", share: 30 }, { color: "#0f3a40", share: 20 }] });
		const { grade } = match({ clip: otherView, reference: sea });
		const skin: Rgb = [0xc2 / 255, 0x96 / 255, 0x82 / 255];
		basicMap(grade.basic)(skin);
		wheelsMap(grade.wheels)(skin);
		const [, a, b] = oklab(skin);
		const hue = (Math.atan2(b, a) * 180) / Math.PI;
		expect(hue).toBeGreaterThan(15);
		expect(hue).toBeLessThan(100);
	});

	test("even an extreme reference stays within the limits", () => {
		const red = drawPatches({ width: 160, height: 90, seed: 9, patches: [{ color: "#ff0000", share: 60 }, { color: "#200000", share: 40 }] });
		const { grade } = match({ clip: ROOM, reference: red });
		expect(Math.abs(grade.basic.temperature)).toBeLessThanOrEqual(100);
		expect(Math.abs(grade.basic.tint)).toBeLessThanOrEqual(60);
		expect(Math.abs(grade.basic.exposure)).toBeLessThanOrEqual(1.6);
		expect(grade.basic.saturation).toBeLessThanOrEqual(150);
		for (const value of [...Object.values(grade.basic), ...Object.values(grade.wheels)]) expect(Number.isFinite(value)).toBe(true);
	});
});

test("a picture matched to itself stays as it is", () => {
	expect(match({ clip: ROOM, reference: ROOM }).grade.basic).toEqual(NO_MATCH.basic);
});

describe("strength", () => {
	const { grade } = match({ clip: changed(ROOM, underLight([1.25, 1, 0.65])), reference: ROOM });

	test("none is no change at all, and all of it is the match", () => {
		expect(atStrength({ grade, strength: 0 }).basic).toEqual(NO_MATCH.basic);
		expect(atStrength({ grade, strength: 0 }).wheels).toMatchObject({ shAmt: 0, mdAmt: 0, hiAmt: 0, shLvl: 0, mdLvl: 0, hiLvl: 0 });
		expect(atStrength({ grade, strength: 100 })).toEqual(grade);
	});

	test("half goes half the way, in the steps of the sliders", () => {
		const half = atStrength({ grade, strength: 50 });
		expect(Math.abs(half.basic.temperature - grade.basic.temperature / 2)).toBeLessThanOrEqual(0.5);
		expect(half.basic.saturation).toBe(Math.round(100 + (grade.basic.saturation - 100) / 2));
		expect(half.wheels.shHue).toBe(grade.wheels.shHue);
	});
});
