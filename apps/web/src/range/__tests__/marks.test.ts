import { describe, expect, test } from "bun:test";
import { mediaTime } from "@/wasm";
import { dragEnd, markedRange, withIn, withOut } from "../marks";

const at = (ticks: number) => mediaTime({ ticks });
const duration = at(1000);

describe("marking a part", () => {
	test("keeps the other end when it still fits", () => {
		expect(withIn({ marks: { out: at(500) }, time: at(200) })).toEqual({ in: at(200), out: at(500) });
		expect(withOut({ marks: { in: at(200) }, time: at(500) })).toEqual({ in: at(200), out: at(500) });
	});

	test("drops the other end when it lies on the wrong side", () => {
		expect(withIn({ marks: { in: at(100), out: at(500) }, time: at(500) })).toEqual({ in: at(500) });
		expect(withIn({ marks: { out: at(500) }, time: at(600) })).toEqual({ in: at(600) });
		expect(withOut({ marks: { in: at(200), out: at(400) }, time: at(200) })).toEqual({ out: at(200) });
	});

	test("one mark reaches to the start or the end", () => {
		expect(markedRange({ marks: { in: at(200) }, duration })).toEqual({ start: at(200), end: at(1000) });
		expect(markedRange({ marks: { out: at(200) }, duration })).toEqual({ start: at(0), end: at(200) });
	});

	test("nothing marked, or nothing left of it, is no part", () => {
		expect(markedRange({ marks: {}, duration })).toBeNull();
		expect(markedRange({ marks: { in: at(1000) }, duration })).toBeNull();
		expect(markedRange({ marks: { in: at(1200), out: at(1500) }, duration })).toBeNull();
		expect(markedRange({ marks: { in: at(800), out: at(1500) }, duration })).toEqual({ start: at(800), end: at(1000) });
	});
});

describe("dragging an end", () => {
	const range = { start: at(200), end: at(500) };
	const drag = (side: "in" | "out", time: number) => dragEnd({ range, side, time: at(time), duration, frame: at(40) });

	test("moves only that end", () => {
		expect(drag("in", 300)).toEqual({ start: at(300), end: at(500) });
		expect(drag("out", 900)).toEqual({ start: at(200), end: at(900) });
	});

	test("stops a frame before the other end, and at the ends of the timeline", () => {
		expect(drag("in", 700)).toEqual({ start: at(460), end: at(500) });
		expect(drag("out", 0)).toEqual({ start: at(200), end: at(240) });
		expect(drag("in", -50)).toEqual({ start: at(0), end: at(500) });
		expect(drag("out", 4000)).toEqual({ start: at(200), end: at(1000) });
	});
});
