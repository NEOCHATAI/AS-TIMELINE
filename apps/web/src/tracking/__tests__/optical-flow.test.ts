import { describe, expect, test } from "bun:test";
import { findFeatures } from "../features";
import { analysisSize, grayFromRgba } from "../gray-frames";
import { followPoints } from "../optical-flow";
import { buildPyramid } from "../pyramid";
import { apply, compose, degreesOf, fitRobustSimilarity, invert, scaleOf, similarityFrom } from "../similarity";
import { centred, gaussian, random, render, texture } from "./scenes";

const WIDTH = 480;
const HEIGHT = 270;
const world = texture({ width: 640, height: 420, seed: 1 });

function pyramidAt({ scale = 1, degrees = 0, tx = 0, ty = 0, seed = 1, noise = 3, gain = 1, lift = 0 }) {
	const view = centred({ width: WIDTH, height: HEIGHT, view: similarityFrom({ scale, degrees, tx, ty }) });
	const { gray, width, height } = render({
		width: WIDTH,
		height: HEIGHT,
		time: 0,
		sprites: [{ look: world, pose: view }],
		seed,
		noise,
		gain,
		lift,
	});
	return { view, pyramid: buildPyramid({ data: gray, width, height }) };
}

function flowErrors(movement: Parameters<typeof pyramidAt>[0]) {
	const before = pyramidAt({ seed: 11 });
	const after = pyramidAt({ ...movement, seed: 12 });
	const spots = findFeatures({ image: before.pyramid[0], limit: 150, distance: 12 });
	const { points, ok } = followPoints({ from: before.pyramid, to: after.pyramid, points: spots });
	const moved = compose({ first: invert(before.view), second: after.view });
	const errors: number[] = [];
	for (let i = 0; i < ok.length; i++) {
		if (!ok[i]) continue;
		const truth = apply(moved, spots[i * 2], spots[i * 2 + 1]);
		errors.push(Math.hypot(points[i * 2] - truth.x, points[i * 2 + 1] - truth.y));
	}
	errors.sort((one, other) => one - other);
	return { tried: ok.length, kept: errors.length, median: errors[errors.length >> 1], worst: errors[errors.length - 1] };
}

describe("following points", () => {
	test("a sub-pixel shift through noise is found to within a tenth of a pixel", () => {
		const { tried, kept, median } = flowErrors({ tx: 3.37, ty: -2.61 });
		expect(tried).toBeGreaterThan(100);
		expect(kept / tried).toBeGreaterThan(0.8);
		expect(median).toBeLessThan(0.08);
	}, 30_000);

	test("darker, turned, zoomed and 25 pixels further still works", () => {
		const { tried, kept, median } = flowErrors({
			tx: 24.4,
			ty: 7.8,
			degrees: 2,
			scale: 1.02,
			gain: 0.7,
			lift: 10,
		});
		expect(kept / tried).toBeGreaterThan(0.6);
		expect(median).toBeLessThan(0.2);
	}, 30_000);

	test("points are not followed into a different picture", () => {
		const before = pyramidAt({});
		const after = pyramidAt({ tx: 150, ty: 60, degrees: 120 });
		const spots = findFeatures({ image: before.pyramid[0], limit: 150, distance: 12 });
		const { ok } = followPoints({ from: before.pyramid, to: after.pyramid, points: spots });
		expect(ok.reduce((sum, value) => sum + value, 0) / ok.length).toBeLessThan(0.05);
	}, 30_000);
});

describe("choosing features", () => {
	test("they are spread over the picture and keep their distance", () => {
		const { pyramid } = pyramidAt({});
		const spots = findFeatures({ image: pyramid[0], limit: 120, distance: 14 });
		const quarters = [0, 0, 0, 0];
		for (let i = 0; i < spots.length; i += 2) {
			quarters[(spots[i] > WIDTH / 2 ? 1 : 0) + (spots[i + 1] > HEIGHT / 2 ? 2 : 0)]++;
			for (let j = 0; j < i; j += 2) {
				expect(Math.hypot(spots[i] - spots[j], spots[i + 1] - spots[j + 1])).toBeGreaterThanOrEqual(14);
			}
		}
		expect(Math.min(...quarters)).toBeGreaterThan(20);
	}, 30_000);

	test("an even picture has none", () => {
		const image = { data: new Float32Array(100 * 80).fill(90), width: 100, height: 80 };
		expect(findFeatures({ image, limit: 50, distance: 5 })).toEqual([]);
	});
});

describe("agreeing on a movement", () => {
	test("40% of wrong pairs don't change the answer", () => {
		const next = random(3);
		const truth = similarityFrom({ scale: 1.03, degrees: 4, tx: 12.3, ty: -5.6 });
		const from: number[] = [];
		const to: number[] = [];
		for (let i = 0; i < 100; i++) {
			const x = 400 * (next() - 0.5);
			const y = 300 * (next() - 0.5);
			const moved = apply(truth, x, y);
			from.push(x, y);
			if (i % 5 < 2) to.push(moved.x + 15 + 20 * next(), moved.y - 10);
			else to.push(moved.x + 0.1 * gaussian(next), moved.y + 0.1 * gaussian(next));
		}
		const fit = fitRobustSimilarity({ from, to, tolerance: 1 });
		expect(fit?.inlierCount).toBe(60);
		if (!fit) return;
		expect(Math.hypot(fit.similarity.tx - truth.tx, fit.similarity.ty - truth.ty)).toBeLessThan(0.05);
		expect(Math.abs(degreesOf(fit.similarity) - 4)).toBeLessThan(0.02);
		expect(Math.abs(scaleOf(fit.similarity) - 1.03)).toBeLessThan(0.0005);
	});
});

describe("grey frames", () => {
	test("the longer side is limited, and small pictures stay as they are", () => {
		expect(analysisSize({ width: 3840, height: 2160, maxSide: 640 })).toEqual({ width: 640, height: 360 });
		expect(analysisSize({ width: 1080, height: 1920, maxSide: 640 })).toEqual({ width: 360, height: 640 });
		expect(analysisSize({ width: 320, height: 240, maxSide: 640 })).toEqual({ width: 320, height: 240 });
	});

	test("colours become their brightness", () => {
		const gray = grayFromRgba({ rgba: new Uint8ClampedArray([255, 255, 255, 255, 0, 255, 0, 255, 0, 0, 0, 255]) });
		expect(gray[0]).toBeCloseTo(255, 3);
		expect(gray[1]).toBeCloseTo(149.7, 1);
		expect(gray[2]).toBe(0);
	});
});
