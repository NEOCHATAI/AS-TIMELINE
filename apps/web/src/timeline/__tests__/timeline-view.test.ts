import { afterEach, describe, expect, test } from "bun:test";
import { glideShare, SmoothScroll } from "../controllers/smooth-scroll";
import { getMountedRange, getSpanInRange } from "../timeline-view";

describe("which clips are drawn", () => {
	test("covers the screen with room on both sides", () => {
		const range = getMountedRange({ left: 5000, width: 1400 });
		expect(range.from).toBeLessThanOrEqual(4600);
		expect(range.to).toBeGreaterThanOrEqual(6800);
	});

	test("stays the same for small scrolls, so nothing renders again", () => {
		expect(getMountedRange({ left: 5200, width: 1400 })).toEqual(getMountedRange({ left: 5100, width: 1400 }));
	});

	test("gives only the visible part of a long clip", () => {
		const range = { from: 1000, to: 3000 };
		expect(getSpanInRange({ range, left: 500, width: 10_000 })).toEqual({ from: 500, to: 2500 });
		expect(getSpanInRange({ range, left: 1200, width: 300 })).toEqual({ from: 0, to: 300 });
		expect(getSpanInRange({ range, left: 4000, width: 300 })).toBeNull();
	});
});

describe("wheel glide", () => {
	const real = { raf: globalThis.requestAnimationFrame, cancel: globalThis.cancelAnimationFrame, match: globalThis.matchMedia };
	afterEach(() => {
		globalThis.requestAnimationFrame = real.raf;
		globalThis.cancelAnimationFrame = real.cancel;
		globalThis.matchMedia = real.match;
	});

	/** Rounds like a browser does. */
	function fakeScroller() {
		let left = 0;
		return {
			scrollWidth: 10_000,
			clientWidth: 1000,
			scrollHeight: 100,
			clientHeight: 100,
			scrollTop: 0,
			get scrollLeft() {
				return left;
			},
			set scrollLeft(value: number) {
				left = Math.round(value);
			},
		} as unknown as HTMLElement;
	}

	function run(frameMs: number, notches: number[]) {
		let queued: FrameRequestCallback | null = null;
		globalThis.requestAnimationFrame = (callback) => {
			queued = callback;
			return 1;
		};
		globalThis.cancelAnimationFrame = () => {
			queued = null;
		};
		globalThis.matchMedia = (() => ({ matches: false })) as unknown as typeof matchMedia;
		const element = fakeScroller();
		const scroll = new SmoothScroll({ getElement: () => element, onMove: () => {} });
		let now = performance.now();
		let frames = 0;
		for (const x of notches) scroll.by({ x, y: 0, isGliding: true });
		while (queued && frames < 2000) {
			const step: FrameRequestCallback = queued;
			queued = null;
			now += frameMs;
			step(now);
			frames++;
		}
		return { left: element.scrollLeft, frames };
	}

	test("arrives exactly, also at 144 frames a second", () => {
		for (const frameMs of [1000 / 144, 1000 / 60, 1000 / 30]) {
			const { left, frames } = run(frameMs, [100]);
			expect(left).toBe(100);
			expect(frames * frameMs).toBeLessThan(500);
		}
	});

	test("adds up quick turns and stops at the ends", () => {
		expect(run(16, [100, 100, 100]).left).toBe(300);
		expect(run(16, [-100]).left).toBe(0);
		expect(run(16, [99_999]).left).toBe(9000);
	});

	test("covers the same distance whatever the frame rate", () => {
		const two = 1 - (1 - glideShare(8)) ** 2;
		expect(two).toBeCloseTo(glideShare(16), 5);
	});
});
