import { describe, expect, test } from "bun:test";
import { factsFromName } from "../font-names";

describe("font facts from a file name", () => {
	test("reads weight and style words", () => {
		expect(factsFromName("Brand Sans-BoldItalic.ttf")).toMatchObject({ family: "Brand Sans", weight: 700, isItalic: true });
	});

	test("a plain name is the regular face", () => {
		expect(factsFromName("Handwritten.otf")).toMatchObject({ family: "Handwritten", weight: 400, isItalic: false });
	});
});
