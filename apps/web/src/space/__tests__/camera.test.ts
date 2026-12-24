import { describe, expect, test } from "bun:test";
import type { SceneTracks } from "@/timeline";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";
import { STANDARD_CAMERA, type CameraSettings, placeCamera, placeClip, pointAtDepth, project, standardDistance } from "../camera";
import { cameraAt } from "../camera-layer";
import { CAMERA_MOVES, applyCameraMove } from "../moves";
import { dragInSpace, isInside, standUp } from "../standing-bounds";

const canvas = { width: 1920, height: 1080 };
const middle = { x: 960, y: 540 };
const flat = { rotateX: 0, rotateY: 0, depth: 0 };
const camera = (change: Partial<CameraSettings> = {}) => placeCamera({ settings: { ...STANDARD_CAMERA, ...change }, canvas });
const seen = ({ x, y, space = flat, pivot = middle, view = camera() }: { x: number; y: number; space?: typeof flat; pivot?: typeof middle; view?: ReturnType<typeof camera> }) => {
	const point = project({ placement: placeClip({ space, pivot, camera: view }), x, y });
	if (!point) throw new Error("behind the camera");
	return point;
};

describe("the camera", () => {
	test("leaves an unturned clip exactly where it was", () => {
		for (const pivot of [middle, { x: 300, y: 900 }]) {
			const point = seen({ x: 123, y: 877, pivot });
			expect(point.x).toBeCloseTo(123, 6);
			expect(point.y).toBeCloseTo(877, 6);
		}
	});

	test("shows a clip twice as far away at half the size", () => {
		const space = { ...flat, depth: standardDistance(canvas) };
		expect(seen({ x: 1960, y: 540, space }).x).toBeCloseTo(1460, 6);
		expect(placeClip({ space, pivot: middle, camera: camera() }).scale).toBeCloseTo(0.5, 9);
	});

	test("turning takes the right side away, tilting the top", () => {
		const turned = { ...flat, rotateY: 40 };
		const [left, right] = [seen({ x: 460, y: 0, space: turned }), seen({ x: 1460, y: 0, space: turned })];
		// Farther away is closer to the middle line.
		expect(540 - right.y).toBeLessThan(540 - left.y);
		const tilted = { ...flat, rotateX: 40 };
		expect(seen({ x: 1460, y: 40, space: tilted }).x).toBeLessThan(seen({ x: 1460, y: 1040, space: tilted }).x);
	});

	test("orbit and rise keep the middle in the middle; right side and top come closer", () => {
		const view = camera({ orbit: 35, rise: 20 });
		const centre = seen({ ...middle, view });
		expect(centre.x).toBeCloseTo(960, 6);
		expect(centre.y).toBeCloseTo(540, 6);
		const orbiting = camera({ orbit: 35 });
		const height = (x: number) => seen({ x, y: 1040, view: orbiting }).y - seen({ x, y: 40, view: orbiting }).y;
		expect(height(1460)).toBeGreaterThan(height(460));
		const above = camera({ rise: 35 });
		const width = (y: number) => seen({ x: 1460, y, view: above }).x - seen({ x: 460, y, view: above }).x;
		expect(width(40)).toBeGreaterThan(width(1040));
	});

	test("looking right and up moves the picture left and down, roll turns it clockwise", () => {
		const point = seen({ ...middle, view: camera({ pan: 5, tilt: 5 }) });
		expect(point.x).toBeLessThan(960);
		expect(point.y).toBeGreaterThan(540);
		const rolled = seen({ x: 1060, y: 540, view: camera({ roll: 90 }) });
		expect(rolled.x).toBeCloseTo(960, 6);
		expect(rolled.y).toBeCloseTo(640, 6);
	});

	test("a clip behind it isn't there, one seen edge-on has no way back", () => {
		expect(project({ placement: placeClip({ space: { ...flat, depth: -2 * standardDistance(canvas) }, pivot: middle, camera: camera() }), ...middle })).toBeNull();
		expect(placeClip({ space: { ...flat, rotateY: 90 }, pivot: middle, camera: camera() }).back).toBeNull();
	});

	test("the way back undoes the way there", () => {
		const { forward, back } = placeClip({ space: { rotateX: 20, rotateY: -50, depth: 400 }, pivot: { x: 500, y: 300 }, camera: camera({ orbit: 30, x: 50, lens: 35, roll: 9 }) });
		const at = (m: readonly number[], [x, y, z]: number[]) => [0, 3, 6].map((row) => m[row] * x + m[row + 1] * y + m[row + 2] * z);
		const [x, y, z] = at(back ?? [], at(forward, [321, 654, 1]));
		expect(x / z).toBeCloseTo(321, 5);
		expect(y / z).toBeCloseTo(654, 5);
	});
});

describe("on the canvas", () => {
	const space = { rotateX: 0, rotateY: 30, depth: 700 };
	const view = camera({ orbit: -25, rise: 10 });
	const bounds = { cx: 960, cy: 540, width: 800, height: 450, rotation: 0 };

	test("a dragged clip stays under the pointer", () => {
		const stood = standUp({ bounds, space, pivot: middle, camera: view });
		if (!stood) throw new Error("behind the camera");
		const from = { x: stood.bounds.cx, y: stood.bounds.cy };
		const to = { x: from.x + 180, y: from.y - 90 };
		const moved = dragInSpace({ standing: stood.standing, from, to });
		const after = project({ placement: placeClip({ space, pivot: { x: middle.x + moved.x, y: middle.y + moved.y }, camera: view }), x: middle.x + moved.x, y: middle.y + moved.y });
		expect(after?.x).toBeCloseTo(to.x, 4);
		expect(after?.y).toBeCloseTo(to.y, 4);
	});

	test("the outline takes clicks inside it only", () => {
		const outline = standUp({ bounds, space, pivot: middle, camera: view })?.standing.outline ?? [];
		const [x, y] = [outline.reduce((sum, p) => sum + p.x, 0) / 4, outline.reduce((sum, p) => sum + p.y, 0) / 4];
		expect(isInside({ outline, x, y })).toBe(true);
		expect(isInside({ outline, x: Math.max(...outline.map((p) => p.x)) + 2, y })).toBe(false);
	});

	test("a point at a depth is the one the camera sees there", () => {
		const point = pointAtDepth({ camera: view, depth: 700, x: 1200, y: 200 });
		if (!point) throw new Error("nothing there");
		const back = project({ placement: placeClip({ space: { ...flat, depth: 700 }, pivot: point, camera: view }), ...point });
		expect(back?.x).toBeCloseTo(1200, 5);
		expect(back?.y).toBeCloseTo(200, 5);
	});
});

test("ready-made moves run over the whole layer, and a new one replaces the last", () => {
	const seconds = (value: number) => mediaTime({ ticks: value * TICKS_PER_SECOND });
	const layer = (change: ReturnType<typeof applyCameraMove>) =>
		({
			overlay: [{ id: "t", type: "effect", name: "", hidden: false, elements: [{ id: "c", type: "effect", effectType: "camera-3d", name: "", startTime: seconds(2), duration: seconds(4), trimStart: seconds(0), trimEnd: seconds(0), ...change }] }],
			main: { id: "m", type: "video", name: "", hidden: false, muted: false, elements: [] },
			audio: [],
		}) as unknown as SceneTracks;
	const move = (id: string, params = {}, animations = {}) => {
		const found = CAMERA_MOVES.find((candidate) => candidate.id === id);
		if (!found) throw new Error(id);
		return applyCameraMove({ move: found, params, animations, duration: seconds(4), canvas });
	};
	const swoop = move("swoop");
	expect(cameraAt({ tracks: layer(swoop), time: seconds(2) })?.orbit).toBeCloseTo(50, 5);
	expect(cameraAt({ tracks: layer(swoop), time: seconds(6) - 1 })?.orbit).toBeCloseTo(0, 1);
	expect(cameraAt({ tracks: layer(swoop), time: seconds(6) })).toBeUndefined();
	const halfway = cameraAt({ tracks: layer(swoop), time: seconds(4) })?.orbit ?? 0;
	expect(halfway).toBeGreaterThan(5);
	expect(halfway).toBeLessThan(45);
	const slide = move("slide", swoop.params, swoop.animations);
	const view = cameraAt({ tracks: layer(slide), time: seconds(2) });
	expect(view).toMatchObject({ orbit: 0, rise: 0, roll: 0, lens: 50 });
	expect(view?.x).toBeCloseTo(-1920 * 0.22, 4);
});
