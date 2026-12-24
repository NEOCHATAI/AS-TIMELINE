import { describe, expect, test } from "bun:test";
import { placeInCell, shapeOf } from "../fit";
import { pickPart, snapToBeat } from "../timing";

const wide = { width: 1920, height: 1080 };
const tall = { width: 1080, height: 1920 };

describe("placeInCell", () => {
	test("a clip of the canvas's shape needs nothing", () => {
		const { params, mask } = placeInCell({ media: wide, canvas: wide, frame: {} });
		expect(params["transform.scaleX"]).toBeCloseTo(1.002, 3);
		expect(params["transform.positionX"]).toBe(0);
		expect(mask).toBeUndefined();
	});

	test("a wide clip fills a tall canvas", () => {
		const { params } = placeInCell({ media: wide, canvas: tall, frame: {} });
		// Shown 1080 px wide and 607.5 px high, so 1920 / 607.5 times larger.
		expect(params["transform.scaleY"]).toBeCloseTo((1920 / 607.5) * 1.002, 2);
	});

	test("half of the canvas is cut with a mask of exactly that size", () => {
		const { params, mask } = placeInCell({ media: wide, canvas: wide, frame: { cell: { x: 0.25, y: 0.5, width: 0.5, height: 1 } } });
		expect(params["transform.positionX"]).toBe(-480);
		expect(Number(mask?.params.width) * 1920 * Number(params["transform.scaleX"])).toBeCloseTo(960, 0);
		expect(mask?.type).toBe("rectangle");
	});

	test("a whole picture stays whole inside its cell, with its edge", () => {
		const { params, mask } = placeInCell({ media: tall, canvas: wide, frame: { cell: { x: 0.5, y: 0.5, width: 0.7, height: 0.7 }, fit: "inside", border: { size: 2, color: "#ffffff" } } });
		expect(params["transform.scaleX"]).toBeCloseTo(0.7, 4);
		expect(mask?.params).toEqual({ width: 1, height: 1, strokeColor: "#ffffff", strokeWidth: 21.6, strokeAlign: "inside" });
	});

	test("a clip whose size isn't known counts as full", () => {
		expect(placeInCell({ media: {}, canvas: tall, frame: {} }).params["transform.scaleX"]).toBeCloseTo(1.002, 3);
	});
});

test("shapes of canvases", () => {
	expect([shapeOf(wide), shapeOf(tall), shapeOf({ width: 1080, height: 1080 }), shapeOf({ width: 1080, height: 1350 })]).toEqual(["wide", "tall", "square", "tall"]);
});

describe("timing", () => {
	test("one use takes the middle", () => expect(pickPart({ length: 10, seconds: 2, use: 0, uses: 1 })).toBe(4));
	test("a clip that is just long enough starts at the beginning", () => expect(pickPart({ length: 2, seconds: 2, use: 0, uses: 1 })).toBe(0));
	test("the closest beat wins", () => expect(snapToBeat({ from: 1, seconds: 0.5, longest: 10, beats: [1.3, 1.45, 1.9] })).toBe(1.45));
	test("a beat that comes too late is not waited for", () => expect(snapToBeat({ from: 0, seconds: 2, longest: 10, beats: [9] })).toBe(2));
	test("never past the end of the video", () => expect(snapToBeat({ from: 0, seconds: 2, longest: 1.2, beats: [2] })).toBe(1.2));
});
