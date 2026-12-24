import { describe, expect, test } from "bun:test";
import { analyzeCameraFrames, type CameraPath } from "../camera-path";
import { apply, compose, degreesOf, IDENTITY, invert, scaleOf, type Similarity, similarityFrom } from "../similarity";
import { correctionAt, solveStabilization, type Stabilization } from "../stabilize";
import { centred, random, render, texture } from "./scenes";

const WIDTH = 480;
const HEIGHT = 270;
const FPS = 30;
const SLOW = 60_000;

/** Hand shake: a handful of waves between 1.5 and 9 Hz, the slow ones the largest. */
function createShake(seed: number) {
	const next = random(seed);
	const wave = () => {
		const parts = [1.6, 2.7, 4.1, 6.3, 8.7].map((frequency) => ({
			frequency: frequency * (0.9 + 0.2 * next()),
			phase: 2 * Math.PI * next(),
			size: 1 / Math.sqrt(frequency),
		}));
		return (time: number) =>
			parts.reduce((sum, part) => sum + part.size * Math.sin(2 * Math.PI * part.frequency * time + part.phase), 0);
	};
	const [x, y, turn, zoom] = [wave(), wave(), wave(), wave()];
	return (time: number, strength = 1): Similarity =>
		similarityFrom({
			scale: 1 + 0.004 * strength * zoom(time),
			degrees: 0.5 * strength * turn(time),
			tx: 4 * strength * x(time),
			ty: 4 * strength * y(time),
		});
}

const pan = (x: number, y = 0): Similarity => ({ ...IDENTITY, tx: x, ty: y });

/** A camera path as the analysis would give it, from where the scene sits in each frame. */
function pathFrom({ views, times }: { views: Similarity[]; times?: number[] }): CameraPath {
	return {
		width: WIDTH,
		height: HEIGHT,
		steps: views.map((view, index) => {
			const { tx, ty, ...rest } =
				index === 0 ? IDENTITY : compose({ first: invert(views[index - 1]), second: view });
			const step = { a: rest.a, b: rest.b, tx, ty };
			return {
				time: times?.[index] ?? index / FPS,
				dx: tx,
				dy: ty,
				rotation: degreesOf(step),
				scale: scaleOf(step),
				confidence: 1,
			};
		}),
	};
}

/** The correction as a movement of the picture, exactly as the renderer is told to draw it. */
function drawn({ stabilization, time }: { stabilization: Stabilization; time: number }): Similarity {
	const { dx, dy, rotation, scale } = correctionAt({ stabilization, time });
	return similarityFrom({ scale, degrees: rotation, tx: dx * WIDTH, ty: dy * HEIGHT });
}

/** How much points of the scene jerk (change of speed per frame, in pixels), over the whole picture. */
function jitter(views: Similarity[]): number {
	let sum = 0;
	let count = 0;
	for (let i = 1; i < views.length - 1; i++) {
		for (const [x, y] of [[-200, -110], [200, -110], [0, 0], [-200, 110], [200, 110]]) {
			const place = apply(invert(views[i]), x, y);
			const [before, now, after] = [views[i - 1], views[i], views[i + 1]].map((view) => apply(view, place.x, place.y));
			sum += (before.x - 2 * now.x + after.x) ** 2 + (before.y - 2 * now.y + after.y) ** 2;
			count++;
		}
	}
	return Math.sqrt(sum / count);
}

/** The narrowest strip of source picture left outside the frame; negative means an empty edge shows. */
function spareEdge({ stabilization, times }: { stabilization: Stabilization; times: number[] }): number {
	let least = Number.POSITIVE_INFINITY;
	for (const [index, time] of times.entries()) {
		const between = index + 1 < times.length ? [(time + times[index + 1]) / 2] : [];
		for (const moment of [time, ...between]) {
			const back = invert(drawn({ stabilization, time: moment }));
			for (const x of [-WIDTH / 2, WIDTH / 2]) {
				for (const y of [-HEIGHT / 2, HEIGHT / 2]) {
					const source = apply(back, x, y);
					least = Math.min(least, WIDTH / 2 - Math.abs(source.x), HEIGHT / 2 - Math.abs(source.y));
				}
			}
		}
	}
	return least;
}

function outcome({ views, stabilization, times }: { views: Similarity[]; stabilization: Stabilization; times?: number[] }) {
	const moments = times ?? views.map((_, index) => index / FPS);
	const steady = views.map((view, index) =>
		compose({ first: view, second: drawn({ stabilization, time: moments[index] }) }),
	);
	return { steady, removed: 1 - jitter(steady) / jitter(views), edge: spareEdge({ stabilization, times: moments }) };
}

describe("reading the camera from pictures", () => {
	test("shake and pan behind a large moving subject, then steadied", () => {
		const shake = createShake(5);
		const world = texture({ width: 1000, height: 560, seed: 1 });
		const subject = texture({ width: 190, height: 190, seed: 9 });
		const views = Array.from({ length: 100 }, (_, i) =>
			compose({ first: pan(180 - 110 * Math.max(0, i / FPS - 0.5)), second: shake(i / FPS) }),
		);
		const frames = views.map((view, i) =>
			render({
				width: WIDTH,
				height: HEIGHT,
				time: i / FPS,
				noise: 3,
				seed: i + 1,
				gain: 1 - 0.15 * Math.sin(i / 20),
				sprites: [
					{ look: world, pose: centred({ width: WIDTH, height: HEIGHT, view }) },
					{
						look: subject,
						pose: similarityFrom({
							scale: 1,
							degrees: 20 * Math.sin(i / 9),
							tx: 40 + 4 * i,
							ty: 150 + 20 * Math.sin(i / 6),
						}),
					},
				],
			}),
		);
		const path = analyzeCameraFrames({ frames });
		expect(path.steps).toHaveLength(100);
		const truth = pathFrom({ views });
		let shift = 0;
		let turn = 0;
		let zoom = 0;
		path.steps.forEach((step, i) => {
			shift = Math.max(shift, Math.hypot(step.dx - truth.steps[i].dx, step.dy - truth.steps[i].dy));
			turn = Math.max(turn, Math.abs(step.rotation - truth.steps[i].rotation));
			zoom = Math.max(zoom, Math.abs(step.scale - truth.steps[i].scale));
		});
		expect(shift).toBeLessThan(0.06);
		expect(turn).toBeLessThan(0.02);
		expect(zoom).toBeLessThan(0.0005);

		const stabilization = solveStabilization({ path, smoothness: 0.5, mode: "smooth" });
		const { removed, edge } = outcome({ views, stabilization });
		expect(removed).toBeGreaterThan(0.95);
		expect(edge).toBeGreaterThanOrEqual(0);
	}, SLOW);

	test("a cut is noticed and one black frame isn't one", () => {
		const one = texture({ width: 700, height: 420, seed: 1 });
		const two = texture({ width: 700, height: 420, seed: 2 });
		const frames = Array.from({ length: 16 }, (_, i) =>
			render({
				width: WIDTH,
				height: HEIGHT,
				time: i / FPS,
				seed: i + 1,
				noise: 2,
				gain: i === 4 ? 0.01 : 1,
				sprites: [{ look: i < 9 ? one : two, pose: centred({ width: WIDTH, height: HEIGHT, view: pan(3 * i) }) }],
			}),
		);
		const { steps } = analyzeCameraFrames({ frames });
		expect(steps[9].isCut).toBe(true);
		for (const index of [1, 2, 3, 7, 8, 10, 12, 15]) expect(steps[index].dx).toBeCloseTo(3, 1);
	}, SLOW);
});

describe("steadying a path", () => {
	const shake = createShake(8);
	const shaky = (seconds: number, move: (time: number) => Similarity = () => IDENTITY, strength = 1) =>
		Array.from({ length: Math.round(seconds * FPS) }, (_, i) =>
			compose({ first: move(i / FPS), second: shake(i / FPS, strength) }),
		);

	test("over 90% of the shake goes at every smoothness, edges stay covered", () => {
		const views = shaky(8, (time) => pan(-60 * time));
		for (const smoothness of [0, 0.5, 1]) {
			const stabilization = solveStabilization({ path: pathFrom({ views }), smoothness, mode: "smooth" });
			const { removed, edge } = outcome({ views, stabilization });
			expect(removed).toBeGreaterThan(0.9);
			expect(edge).toBeGreaterThanOrEqual(0);
			expect(stabilization.zoom).toBeLessThanOrEqual(1.35);
			expect(stabilization.isLimited).toBe(false);
		}
	});

	test("a steady pan or zoom is left alone", () => {
		const moves = [
			(time: number) => pan(-90 * time, 12 * time),
			(time: number) => similarityFrom({ scale: 1.05 ** time, degrees: 2 * time, tx: 0, ty: 0 }),
		];
		for (const move of moves) {
			const views = Array.from({ length: 180 }, (_, i) => move(i / FPS));
			const stabilization = solveStabilization({ path: pathFrom({ views }), smoothness: 0.5, mode: "smooth" });
			expect(stabilization.zoom).toBeLessThan(1.01);
		}
	});

	test("lock holds the picture still to a tenth of a pixel", () => {
		const views = shaky(6);
		const stabilization = solveStabilization({ path: pathFrom({ views }), smoothness: 0.5, mode: "lock" });
		const { steady, edge } = outcome({ views, stabilization });
		const places = steady.map((view) => apply(view, 100, 60));
		const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
		expect(spread(places.map(({ x }) => x))).toBeLessThan(0.1);
		expect(spread(places.map(({ y }) => y))).toBeLessThan(0.1);
		expect(edge).toBeGreaterThanOrEqual(0);
		expect(stabilization.isLimited).toBe(false);
	});

	test("lock on a camera that travels falls back to smoothing", () => {
		const views = shaky(6, (time) => pan(-70 * time));
		const stabilization = solveStabilization({ path: pathFrom({ views }), smoothness: 0.5, mode: "lock" });
		const { removed, edge } = outcome({ views, stabilization });
		expect(stabilization.isLimited).toBe(true);
		expect(stabilization.zoom).toBeLessThanOrEqual(1.35);
		expect(removed).toBeGreaterThan(0.9);
		expect(edge).toBeGreaterThanOrEqual(0);
	});

	test("never zooms past the limit or shows an edge, however wild the shake", () => {
		const jolt = (time: number) => pan(Math.abs(time - 3) < 0.05 ? 220 : 0);
		for (const [views, maxZoom] of [
			[shaky(6, undefined, 4), 1.1],
			[shaky(6, undefined, 10), 1.35],
			[shaky(6, jolt), 1.2],
			[shaky(6), 1],
		] as Array<[Similarity[], number]>) {
			for (const mode of ["smooth", "lock"] as const) {
				const stabilization = solveStabilization({ path: pathFrom({ views }), smoothness: 0.7, mode, maxZoom });
				const { removed, edge } = outcome({ views, stabilization });
				expect(stabilization.zoom).toBeLessThanOrEqual(maxZoom);
				expect(stabilization.isLimited).toBe(true);
				expect(edge).toBeGreaterThanOrEqual(-1e-6);
				expect(removed).toBeGreaterThanOrEqual(-0.01);
			}
		}
	});

	test("shots on both sides of a cut are steadied apart", () => {
		const views = shaky(4);
		const path = pathFrom({ views });
		path.steps[60] = { ...path.steps[60], dx: 0, dy: 0, rotation: 0, scale: 1, confidence: 0, isCut: true };
		const alone = solveStabilization({
			path: { ...path, steps: path.steps.slice(0, 60) },
			smoothness: 0.5,
			mode: "smooth",
		});
		const both = solveStabilization({ path, smoothness: 0.5, mode: "smooth" });
		const time = 58 / FPS;
		const one = correctionAt({ stabilization: alone, time });
		const other = correctionAt({ stabilization: both, time });
		expect(other.dx / both.zoom).toBeCloseTo(one.dx / alone.zoom, 4);
		expect(other.rotation).toBeCloseTo(one.rotation, 2);
	});
});

describe("storing it", () => {
	test("a minute at 30 fps stays under 20 KB and survives JSON", () => {
		const shake = createShake(2);
		const views = Array.from({ length: 1800 }, (_, i) => shake(i / FPS, 1.5));
		const stabilization = solveStabilization({ path: pathFrom({ views }), smoothness: 0.5, mode: "smooth" });
		const text = JSON.stringify(stabilization);
		expect(text.length).toBeLessThan(20_000);
		const copy: Stabilization = JSON.parse(text);
		expect(copy).toEqual(stabilization);
		expect(correctionAt({ stabilization: copy, time: 31.21 })).toEqual(correctionAt({ stabilization, time: 31.21 }));
	});

	test("blends between frames and holds outside the range", () => {
		const shake = createShake(2);
		const times = Array.from({ length: 60 }, (_, i) => 5 + i / FPS);
		const stabilization = solveStabilization({
			path: pathFrom({ views: times.map((time) => shake(time)), times }),
			smoothness: 0.5,
			mode: "smooth",
		});
		const at = (time: number) => correctionAt({ stabilization, time });
		expect(at(0)).toEqual(at(5));
		expect(at(99)).toEqual(at(times[59]));
		expect(at((times[10] + times[11]) / 2).dx).toBeCloseTo((at(times[10]).dx + at(times[11]).dx) / 2, 8);
	});

	test("frames at uneven times keep their own correction", () => {
		const shake = createShake(4);
		const next = random(6);
		let time = 0;
		const times = Array.from({ length: 150 }, () => (time += next() < 0.1 ? 0.1 : 0.02 + 0.02 * next()));
		const views = times.map((moment) => shake(moment));
		const stabilization = solveStabilization({ path: pathFrom({ views, times }), smoothness: 0.5, mode: "lock" });
		const { steady, edge } = outcome({ views, stabilization, times });
		const places = steady.map((view) => apply(view, 100, 60).x);
		expect(Math.max(...places) - Math.min(...places)).toBeLessThan(0.15);
		expect(edge).toBeGreaterThanOrEqual(0);
	});

	test("nothing to analyse means nothing to correct", () => {
		const path: CameraPath = { width: 0, height: 0, steps: [] };
		const stabilization = solveStabilization({ path, smoothness: 0.5, mode: "smooth" });
		expect(correctionAt({ stabilization, time: 1 })).toEqual({ dx: 0, dy: 0, rotation: 0, scale: 1 });
	});
});
