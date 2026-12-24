import { describe, expect, test } from "bun:test";
import { matteAt, missingStretches } from "../coverage";
import { getCutoutModel, modelSize } from "../models";
import { toGrey, toPlanes, toShares, withoutFlicker } from "../pixels";
import type { MatteFile } from "../types";

const matte = (from: number, to: number, model: MatteFile["model"] = "people"): MatteFile => ({ id: `${from}`, model, from, to, file: new File([], "matte") });

describe("which parts are cut out", () => {
	const mattes = [matte(4, 6), matte(1, 3), matte(0, 20, "anything")];
	test("finds the gaps around and between what is there", () => {
		expect(missingStretches({ mattes, model: "people", wanted: { from: 0, to: 8 } })).toEqual([
			{ from: 0, to: 1 },
			{ from: 3, to: 4 },
			{ from: 6, to: 8 },
		]);
	});
	test("nothing is missing inside one, or by a rounding error", () => {
		expect(missingStretches({ mattes, model: "people", wanted: { from: 1.2, to: 2.9 } })).toEqual([]);
		expect(missingStretches({ mattes, model: "people", wanted: { from: 0.97, to: 3.03 } })).toEqual([]);
	});
	test("everything is missing without one of the same kind", () => {
		expect(missingStretches({ mattes: [mattes[2]], model: "people", wanted: { from: 2, to: 5 } })).toEqual([{ from: 2, to: 5 }]);
	});
	test("looks a moment up", () => {
		expect(matteAt({ mattes, model: "people", time: 4.5 })?.id).toBe("4");
		expect(matteAt({ mattes, model: "people", time: 3.5 })).toBeNull();
		expect(matteAt({ mattes, model: "people", time: 6.01 })?.id).toBe("4");
	});
});

describe("what a network reads and answers", () => {
	test("pictures are looked at in sizes it can take", () => {
		const { size } = getCutoutModel("people");
		expect(modelSize({ size, width: 1920, height: 1080 })).toEqual({ width: 896, height: 512 });
		expect(modelSize({ size, width: 1080, height: 1920 })).toEqual({ width: 512, height: 896 });
		expect(modelSize({ size, width: 6000, height: 1000 })).toEqual({ width: 1024, height: 512 });
		expect(modelSize({ size: { square: 1024 }, width: 1920, height: 1080 })).toEqual({ width: 1024, height: 1024 });
	});
	test("colours go to planes, one after the other", () => {
		const planes = toPlanes({ rgba: new Uint8ClampedArray([255, 0, 51, 255, 0, 255, 102, 255]), mean: [0.5, 0.5, 0.5], deviation: [0.5, 0.5, 0.5] });
		expect([...planes].map((value) => Number(value.toFixed(3)))).toEqual([1, -1, -1, 1, -0.6, -0.2]);
	});
	test("raw answers are squeezed, others only kept in range", () => {
		expect([...toShares({ values: [-20, 0, 20], isRaw: true })].map((value) => Number(value.toFixed(3)))).toEqual([0, 0.5, 1]);
		expect([...toShares({ values: [-0.1, 0.25, 1.2, Number.NaN], isRaw: false })]).toEqual([0, 0.25, 1, 0]);
	});
	test("shares become grey", () => {
		const into = new Uint8ClampedArray(8);
		toGrey({ shares: new Float32Array([0, 1]), into });
		expect([...into]).toEqual([0, 0, 0, 255, 255, 255, 255, 255]);
	});
});

test("only a picture that disagrees with both its neighbours is corrected", () => {
	const flat = (...values: number[]) => new Float32Array(values);
	const steady = withoutFlicker({ before: flat(1, 1, 0, 0.5), now: flat(0.2, 0.5, 0.05, 0.6), after: flat(0.96, 0, 0, 0.9) });
	expect([...steady].map((value) => Number(value.toFixed(2)))).toEqual([0.98, 0.5, 0.05, 0.6]);
});
