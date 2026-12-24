import { describe, expect, test } from "bun:test";
import { resolveAnimationPathValueAtTime } from "@/animation";
import type { VideoElement } from "@/timeline";
import { packCorrections } from "@/tracking/stabilization-data";
import { mediaTime, TICKS_PER_SECOND, ZERO_MEDIA_TIME } from "@/wasm";
import { placeFootage } from "../place";
import { simplify } from "../simplify";
import { bakeSettings, momentAt, targetPath } from "../target-path";

const seconds = (value: number) => mediaTime({ ticks: Math.round(value * TICKS_PER_SECOND) });
const clipWith = (change: Partial<VideoElement>): VideoElement => ({
	id: "clip",
	type: "video",
	name: "clip",
	mediaId: "file",
	startTime: seconds(5),
	duration: seconds(4),
	trimStart: seconds(1),
	trimEnd: ZERO_MEDIA_TIME,
	params: {},
	...change,
});
const picture = { width: 1280, height: 720 };
const canvas = { width: 1080, height: 1920 };
/** Moves right by a tenth of the picture per second. */
const track = {
	samples: Array.from({ length: 151 }, (_, i) => ({ time: i / 30, x: 0.2 + i / 300, y: 0.4, scale: 1 + i / 300, rotation: i / 10, confidence: 1 })),
};

describe("from the footage to the canvas", () => {
	const clip = clipWith({
		params: { "transform.positionX": 120, "transform.positionY": -40, "transform.scaleX": 2.4, "transform.scaleY": 2.4, "transform.rotate": 25 },
		stabilizer: {
			mode: "smooth",
			smoothness: 50,
			maxZoom: 25,
			from: 0,
			to: 5,
			solved: packCorrections({ corrections: [{ time: 0, dx: 0.02, dy: -0.03, rotation: 3, scale: 1.1 }], zoom: 1.1, isLimited: false }),
		},
	});

	test("there and back again", () => {
		const { toCanvas, toFootage } = placeFootage({ clip, picture, canvas, localTime: 0, fileSeconds: 1 });
		for (const spot of [{ x: 0.5, y: 0.5 }, { x: 0.1, y: 0.9 }, { x: 0.83, y: 0.07 }]) {
			const back = toFootage(toCanvas(spot));
			expect(back.x).toBeCloseTo(spot.x, 4);
			expect(back.y).toBeCloseTo(spot.y, 4);
		}
	});

	test("the middle of an untouched clip is the middle of the canvas", () => {
		const { toCanvas, scale } = placeFootage({ clip: clipWith({}), picture, canvas, localTime: 0, fileSeconds: 1 });
		expect(toCanvas({ x: 0.5, y: 0.5 })).toEqual({ x: 0, y: 0 });
		expect(toCanvas({ x: 1, y: 0.5 }).x).toBeCloseTo(540, 6);
		expect(scale).toBeCloseTo(1080 / 1280, 6);
	});
});

describe("a track on the timeline", () => {
	test("starts where the clip starts and leaves out the trimmed part", () => {
		const path = targetPath({ clip: clipWith({}), picture, canvas, track });
		expect(path[0].time).toBeCloseTo(seconds(5), -3);
		expect(path.at(-1)?.time).toBeCloseTo(seconds(9), -3);
		expect(momentAt({ path, time: seconds(6) })?.picture.x).toBeCloseTo(0.4, 3);
	});

	test("runs the other way for a clip played backwards", () => {
		const path = targetPath({ clip: clipWith({ trimStart: ZERO_MEDIA_TIME, trimEnd: seconds(1), retime: { rate: 1, reverse: true } }), picture, canvas, track });
		const [first, last] = [path[0], path.at(-1)];
		expect(first.picture.x).toBeGreaterThan(last?.picture.x ?? 1);
		expect(momentAt({ path, time: seconds(6) })?.picture.x).toBeCloseTo(0.2 + 0.4, 2);
	});

	test("keyframes stay as close as asked, with far fewer of them", () => {
		const points = Array.from({ length: 900 }, (_, i) => ({ time: i * 4000, value: 300 * Math.sin(i / 60) }));
		const kept = simplify({ points, tolerance: 0.33 });
		// A chord of a curve this bent can span about 5.6 frames, so 160 is the best there is.
		expect(kept.length).toBeLessThan(190);
		const { animations } = bakeSettings({ animations: undefined, settings: [{ propertyPath: "transform.positionX", points, tolerance: 0.33 }] });
		for (const { time, value } of points) {
			const shown = resolveAnimationPathValueAtTime({ animations, propertyPath: "transform.positionX", localTime: time, fallbackValue: 0 });
			expect(Math.abs(shown - value)).toBeLessThan(0.34);
		}
	});

	test("something that stands still gets a plain value, no keyframes", () => {
		const points = [0, 1, 2].map((time) => ({ time, value: 12 }));
		const { animations, still } = bakeSettings({ animations: undefined, settings: [{ propertyPath: "transform.rotate", points, tolerance: 0.1 }] });
		expect(still).toEqual({ "transform.rotate": 12 });
		expect(animations?.["transform.rotate"]).toBeUndefined();
	});
});
