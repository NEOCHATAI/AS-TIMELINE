import { describe, expect, test } from "bun:test";
import { fromLinear, type Rgb, toLinear } from "@/grading/color-math";
import { compileShader } from "@/effects/__tests__/shader-on-cpu";
import { fragmentSource } from "@/services/renderer/fx/shader-source";
import { skinLikeness, SKIN_GLSL } from "../skin-model";

const hex = (value: string): Rgb => [1, 3, 5].map((at) => Number.parseInt(value.slice(at, at + 2), 16) / 255) as Rgb;
const rgb = (...values: Rgb): Rgb => values.map((value) => value / 255) as Rgb;
const inLight = (color: Rgb, stops: number): Rgb => color.map((value) => fromLinear(toLinear(value) * 2 ** stops)) as Rgb;

// Monk Skin Tone scale (Ellis Monk with Google, 2022), lightest to darkest.
const MONK = ["#f6ede4", "#f3e7db", "#f7ead0", "#eadaba", "#d7bd96", "#a07e56", "#825c43", "#604134", "#3a312a", "#292420"].map(hex);
// Fitzpatrick types I-II to VI as Unicode's emoji show them.
const FITZPATRICK = ["#f7dece", "#f3d2a2", "#d5ab88", "#af7e57", "#7c533e"].map(hex);
// "Dark skin" and "light skin" of the ColorChecker chart, in sRGB.
const CHART_SKIN = [rgb(115, 82, 68), rgb(194, 150, 130)];
const NOT_SKIN: Record<string, Rgb> = {
	foliage: rgb(87, 108, 67),
	"blue sky": rgb(98, 122, 157),
	"blue flower": rgb(133, 128, 177),
	"bluish green": rgb(103, 189, 170),
	"purplish blue": rgb(80, 91, 166),
	purple: rgb(94, 60, 108),
	"yellow green": rgb(157, 188, 64),
	blue: rgb(56, 61, 150),
	green: rgb(70, 148, 73),
	red: rgb(175, 54, 60),
	yellow: rgb(231, 199, 31),
	magenta: rgb(187, 86, 149),
	cyan: rgb(8, 133, 161),
	white: [1, 1, 1],
	black: [0, 0, 0],
	"light grey": rgb(200, 200, 200),
	"dark grey": rgb(52, 52, 52),
	lipstick: hex("#a3263a"),
};

describe("every skin tone counts as skin", () => {
	test("the whole Monk scale, from very light to very dark", () => {
		for (const color of MONK) expect(skinLikeness(color)).toBeGreaterThan(0.6);
	});
	test("the Fitzpatrick types and the colour chart", () => {
		for (const color of [...FITZPATRICK, ...CHART_SKIN]) expect(skinLikeness(color)).toBeGreaterThan(0.9);
	});
	test("in shade and in brighter light", () => {
		for (const color of MONK.slice(2, 8)) expect(skinLikeness(inLight(color, -1))).toBeGreaterThan(0.6);
		for (const color of MONK.slice(4)) expect(skinLikeness(inLight(color, 0.7))).toBeGreaterThan(0.6);
	});
});

test("colours that are clearly something else don't", () => {
	for (const [name, color] of Object.entries(NOT_SKIN)) expect([name, skinLikeness(color) < 0.05]).toEqual([name, true]);
});

test("the range can be widened, narrowed and moved", () => {
	const lips = hex("#b5535a");
	expect(skinLikeness(lips)).toBeLessThan(0.2);
	expect(skinLikeness(lips, { spread: 20 })).toBeGreaterThan(skinLikeness(lips));
	expect(skinLikeness(lips, { shift: -20 })).toBeGreaterThan(skinLikeness(lips));
	expect(skinLikeness(CHART_SKIN[1], { spread: -40 })).toBeLessThan(0.1);
});

test("the shader says the same", () => {
	const shader = compileShader(fragmentSource(`${SKIN_GLSL}\nvec4 effect(vec2 uv) { return vec4(vec3(skinLikeness(vec3(P(0), P(1), P(2)), P(3), P(4))), 1.0); }`));
	const sampler = { size: [1, 1], read: () => [0, 0, 0, 1] };
	const colors = [...MONK, ...FITZPATRICK, ...CHART_SKIN, ...Object.values(NOT_SKIN), hex("#b5535a"), hex("#c98276")];
	for (const [shift, spread] of [[0, 0], [8, -6], [-10, 12]]) {
		for (const color of colors) {
			const numbers = [...color, shift, spread, 0, 0, 0];
			const run = shader({
				u_image: sampler,
				u_original: sampler,
				u_curve: sampler,
				u_lut: sampler,
				u_resolution: [1, 1],
				u_time: 0,
				u_p: [numbers.slice(0, 4), numbers.slice(4, 8), [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
				u_pass: 0,
				u_final: 1,
			});
			expect(run([0.5, 0.5])[0]).toBeCloseTo(skinLikeness(color, { shift, spread }), 3);
		}
	}
});
