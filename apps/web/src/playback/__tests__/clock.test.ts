import { describe, expect, test } from "bun:test";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";
import { playedTo } from "../clock";
import { nextSpeed, speedLabel } from "../shuttle";

const fps = { numerator: 25, denominator: 1 };
const at = (seconds: number) => mediaTime({ ticks: Math.round(seconds * TICKS_PER_SECOND) });
const duration = at(10);

function play({ from = 0, elapsed, speed = 1, loop }: { from?: number; elapsed: number; speed?: number; loop?: [number, number] }) {
	const range = loop ? { start: at(loop[0]), end: at(loop[1]) } : null;
	const { time, restartsAt, hasEnded } = playedTo({ from: at(from), elapsed, speed, duration, loop: range, fps });
	return {
		time: time / TICKS_PER_SECOND,
		...(restartsAt !== undefined && { restartsAt: Number((restartsAt / TICKS_PER_SECOND).toFixed(6)) }),
		...(hasEnded && { hasEnded }),
	};
}

describe("the clock", () => {
	test("follows the speed, on whole frames", () => {
		expect(play({ from: 1, elapsed: 2 })).toEqual({ time: 3 });
		expect(play({ from: 1, elapsed: 1.01, speed: 4 })).toEqual({ time: 5.04 });
		expect(play({ from: 9, elapsed: 2, speed: -2 })).toEqual({ time: 5 });
	});

	test("stops at both ends", () => {
		expect(play({ from: 8, elapsed: 5 })).toEqual({ time: 10, hasEnded: true });
		expect(play({ from: 1, elapsed: 5, speed: -4 })).toEqual({ time: 0, hasEnded: true });
	});
});

describe("looping the marked part", () => {
	test("goes round at its end and keeps the beat", () => {
		expect(play({ from: 2, elapsed: 1.99, loop: [2, 4] })).toEqual({ time: 3.96 });
		expect(play({ from: 2, elapsed: 2, loop: [2, 4] })).toEqual({ time: 2, restartsAt: 2 });
		expect(play({ from: 2, elapsed: 2.5, loop: [2, 4] })).toEqual({ time: 2.52, restartsAt: 2.5 });
	});

	test("survives being away for many rounds", () => {
		expect(play({ from: 2, elapsed: 61, loop: [2, 4] })).toEqual({ time: 3, restartsAt: 3 });
	});

	test("plays on to the end when started after the part", () => {
		expect(play({ from: 6, elapsed: 1, loop: [2, 4] })).toEqual({ time: 7 });
		expect(play({ from: 6, elapsed: 4, loop: [2, 4] })).toEqual({ time: 2, restartsAt: 2 });
	});

	test("the end of the part is never shown, not even when rounding reaches it", () => {
		expect(play({ from: 9, elapsed: 0.999, loop: [0, 10] })).toEqual({ time: 9.96 });
		expect(play({ from: 3, elapsed: 0.99, speed: 1, loop: [3, 3.04] })).toEqual({ time: 3, restartsAt: 3.03 });
	});

	test("works backwards", () => {
		expect(play({ from: 3, elapsed: 0.5, speed: -1, loop: [2, 4] })).toEqual({ time: 2.52 });
		expect(play({ from: 3, elapsed: 1, speed: -1, loop: [2, 4] })).toEqual({ time: 3.96, restartsAt: 4 });
		expect(play({ from: 3, elapsed: 1, speed: -2, loop: [2, 4] })).toEqual({ time: 3, restartsAt: 3 });
		expect(play({ from: 1, elapsed: 2, speed: -1, loop: [2, 4] })).toEqual({ time: 3, restartsAt: 3 });
	});
});

describe("J and L", () => {
	const press = (direction: 1 | -1, start: number, times: number) => {
		let speed = start;
		return Array.from({ length: times }, () => {
			speed = nextSpeed({ current: speed, direction });
			return speed;
		});
	};

	test("go faster with every press, up to a limit", () => {
		expect(press(1, 0, 5)).toEqual([1, 2, 4, 8, 8]);
		expect(press(-1, 0, 4)).toEqual([-1, -2, -4, -4]);
	});

	test("turning around starts at normal speed", () => {
		expect(press(-1, 8, 2)).toEqual([-1, -2]);
		expect(press(1, -4, 2)).toEqual([1, 2]);
	});

	test("have a label", () => {
		expect([speedLabel(4), speedLabel(-2)]).toEqual(["4x", "−2x"]);
	});
});
