import { describe, expect, test } from "bun:test";
import { similarityFrom } from "../similarity";
import { trackTargetInFrames } from "../track-target";
import { centred, render, type Sprite, texture } from "./scenes";

const WIDTH = 480;
const HEIGHT = 270;
const FPS = 30;
const TARGET = { width: 90, height: 70 };
const SLOW = 60_000;

const world = texture({ width: 760, height: 520, seed: 1 });
const look = texture({ width: 96, height: 76, seed: 7 });
const other = texture({ width: 126, height: 126, seed: 9 });

interface Pose {
	x: number;
	y: number;
	scale?: number;
	degrees?: number;
}

/** Films a target that moves along `path` and compares what the tracker says with where it really was. */
function film({
	frames: count,
	anchor = 0,
	path,
	background = (time) => ({ x: WIDTH / 2 - 20 * time, y: HEIGHT / 2 + 5 * time }),
	inFront = () => [],
	behind = () => [],
	margin = 0,
	noise = 3,
	light = () => ({}),
	lookAt = () => look,
}: {
	frames: number;
	anchor?: number;
	path: (time: number) => Pose;
	background?: (time: number) => Pose | null;
	inFront?: (time: number) => Sprite[];
	behind?: (time: number) => Sprite[];
	/** How much wider the drawn box is than the target. */
	margin?: number;
	noise?: number;
	light?: (time: number) => { gain?: number; lift?: number };
	lookAt?: (time: number) => typeof look;
}) {
	const place = ({ x, y, scale = 1, degrees = 0 }: Pose) => similarityFrom({ scale, degrees, tx: x, ty: y });
	const frames = Array.from({ length: count }, (_, index) => {
		const time = index / FPS;
		const back = background(time);
		return render({
			width: WIDTH,
			height: HEIGHT,
			time,
			seed: index + 1,
			noise,
			...light(time),
			sprites: [
				...(back ? [{ look: world, pose: place(back) }] : []),
				...behind(time),
				...(back ? [{ look: lookAt(time), pose: place(path(time)), ...TARGET }] : []),
				...inFront(time),
			],
		});
	});
	const start = path(anchor / FPS);
	const size = {
		width: ((TARGET.width + margin) * (start.scale ?? 1)) / WIDTH,
		height: ((TARGET.height + margin) * (start.scale ?? 1)) / HEIGHT,
	};
	const track = trackTargetInFrames({
		frames,
		anchorIndex: anchor,
		box: {
			x: (start.x + 0.5) / WIDTH - size.width / 2,
			y: (start.y + 0.5) / HEIGHT - size.height / 2,
			...size,
		},
	});
	let pixels = 0;
	let scale = 0;
	let degrees = 0;
	for (const sample of track.samples) {
		const truth = path(sample.time);
		const away = Math.hypot(sample.x * WIDTH - 0.5 - truth.x, sample.y * HEIGHT - 0.5 - truth.y);
		pixels = Math.max(pixels, away);
		scale = Math.max(scale, Math.abs((sample.scale * (start.scale ?? 1)) / (truth.scale ?? 1) - 1));
		degrees = Math.max(degrees, Math.abs(sample.rotation - (truth.degrees ?? 0) + (start.degrees ?? 0)));
	}
	const seen = new Set(track.samples.map(({ time }) => Math.round(time * FPS)));
	const missing = frames.map((_, index) => index).filter((index) => !seen.has(index));
	return { track, missing, worst: { pixels, scale, degrees } };
}

const blockAt = ({ x, y }: { x: number; y: number }): Sprite => ({
	look: other,
	pose: similarityFrom({ scale: 1, degrees: 0, tx: x, ty: y }),
});

describe("following a target", () => {
	test("moving, turning, growing, in changing light, both ways from the middle", () => {
		const { track, missing, worst } = film({
			frames: 60,
			anchor: 30,
			path: (time) => ({
				x: 130 + 90 * time,
				y: 130 + 30 * Math.sin(time * 3),
				scale: 1 + 0.25 * Math.sin(time * 1.3),
				degrees: 18 * Math.sin(time * 2),
			}),
			light: (time) => ({ gain: 1 - 0.25 * Math.sin(time), lift: 8 * Math.sin(time * 2) }),
		});
		expect(missing).toEqual([]);
		expect(track.lostAt).toBeUndefined();
		expect(track.samples.map(({ time }) => time)).toEqual(Array.from({ length: 60 }, (_, i) => i / FPS));
		expect(track.samples[30]).toMatchObject({ scale: 1, rotation: 0, confidence: 1 });
		expect(worst.pixels).toBeLessThan(0.3);
		expect(worst.scale).toBeLessThan(0.01);
		expect(worst.degrees).toBeLessThan(0.3);
	}, SLOW);

	test("20 pixels per frame from a standing start", () => {
		const { missing, worst } = film({
			frames: 20,
			path: (time) => ({ x: 80 + 20 * Math.max(0, time * FPS - 4), y: 130 }),
		});
		expect(missing).toEqual([]);
		expect(worst.pixels).toBeLessThan(0.2);
	}, SLOW);

	test("heavy noise", () => {
		const { missing, worst } = film({
			frames: 40,
			noise: 12,
			path: (time) => ({ x: 150 + 50 * time, y: 130, scale: 1 + 0.1 * time, degrees: 10 * time }),
		});
		expect(missing).toEqual([]);
		expect(worst.pixels).toBeLessThan(0.3);
		expect(worst.scale).toBeLessThan(0.01);
	}, SLOW);

	test("something else crossing the background doesn't take it along", () => {
		const { missing, worst } = film({
			frames: 70,
			path: (time) => ({ x: 200 + 20 * time, y: 130 + 10 * time, degrees: 5 * time }),
			behind: (time) => [blockAt({ x: -60 + 260 * time, y: 120 })],
		});
		expect(missing).toEqual([]);
		expect(worst.pixels).toBeLessThan(0.2);
	}, SLOW);

	test("a box drawn too large doesn't stick to the background in it", () => {
		// Nearly half of what is in the box is background here, and it moves just 0.3 pixels per frame.
		const { missing, worst } = film({
			frames: 80,
			margin: 40,
			background: () => ({ x: WIDTH / 2, y: HEIGHT / 2 }),
			path: (time) => ({ x: 150 + 9 * time, y: 130 }),
		});
		expect(missing).toEqual([]);
		expect(worst.pixels).toBeLessThan(0.4);
	}, SLOW);

	test("a target that slowly becomes something else is kept", () => {
		const later = texture({ width: 96, height: 76, seed: 17 });
		const { missing, worst } = film({
			frames: 90,
			path: (time) => ({ x: 150 + 50 * time, y: 130 }),
			lookAt: (time) => {
				const share = Math.min(1, (time * FPS) / 70);
				return { ...look, data: look.data.map((value, i) => value * (1 - share) + later.data[i] * share) };
			},
		});
		expect(missing).toEqual([]);
		expect(worst.pixels).toBeLessThan(4);
	}, SLOW);
});

describe("losing a target", () => {
	test("leaving the picture is reported, and nothing is made up afterwards", () => {
		const { track, missing, worst } = film({
			frames: 70,
			path: (time) => ({ x: 300 + 150 * time, y: 130 }),
		});
		// Its middle crosses the edge at frame 36.
		expect(track.lostAt).toHaveLength(1);
		expect(Math.abs((track.lostAt?.[0] ?? 0) * FPS - 36)).toBeLessThanOrEqual(3);
		expect(missing).toEqual(Array.from({ length: 70 - missing[0] }, (_, i) => missing[0] + i));
		expect(worst.pixels).toBeLessThan(0.3);
	}, SLOW);

	test("it is picked up again after something passed in front", () => {
		const { track, missing, worst } = film({
			frames: 70,
			path: (time) => ({ x: 200 + 20 * time, y: 130 }),
			inFront: (time) => [blockAt({ x: -60 + 260 * time, y: 130 })],
		});
		expect(track.lostAt).toHaveLength(1);
		expect(missing.length).toBeGreaterThan(8);
		expect(missing.length).toBeLessThan(24);
		expect(track.samples[track.samples.length - 1].time).toBeCloseTo(69 / FPS, 5);
		// Half hidden is less exact, but it must never ride along with what is in front.
		expect(worst.pixels).toBeLessThan(1.5);
	}, SLOW);

	test("what stays in front is not mistaken for the target", () => {
		const { track, missing, worst } = film({
			frames: 80,
			path: (time) => ({ x: 220 + 10 * time, y: 130 }),
			inFront: (time) => [blockAt({ x: Math.min(235, 40 + 100 * time), y: 130 })],
		});
		expect(track.lostAt).toHaveLength(1);
		expect(missing[missing.length - 1]).toBe(79);
		expect(worst.pixels).toBeLessThan(1.5);
	}, SLOW);

	test("a cut to another shot ends it on that frame", () => {
		const { track, missing } = film({
			frames: 40,
			path: (time) => ({ x: 150 + 50 * time, y: 130 }),
			background: (time) => (time * FPS < 19.5 ? { x: WIDTH / 2, y: HEIGHT / 2 } : null),
			behind: (time) =>
				time * FPS < 19.5
					? []
					: [{ look: world, pose: similarityFrom({ scale: 1.3, degrees: 90, tx: 200, ty: 100 }) }],
		});
		expect(track.lostAt).toEqual([20 / FPS]);
		expect(missing).toHaveLength(20);
	}, SLOW);

	test("an even wall can't be followed, and says so at once", () => {
		const frames = Array.from({ length: 5 }, (_, index) =>
			render({ width: 160, height: 90, time: index / FPS, seed: index, sprites: [], lift: 120, noise: 1 }),
		);
		const track = trackTargetInFrames({
			frames,
			anchorIndex: 0,
			box: { x: 0.3, y: 0.3, width: 0.4, height: 0.4 },
		});
		expect(track.samples).toHaveLength(1);
		expect(track.lostAt).toEqual([0]);
	});
});
