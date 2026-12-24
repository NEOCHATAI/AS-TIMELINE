// Where things land on the canvas once clips have depth and a camera looks at them.
//
// The canvas is the plane at depth 0, measured in canvas pixels from its middle:
// x to the right, y down, z away from the viewer. The standard camera stands
// where that plane fills the picture exactly, so a clip that is switched to 3D
// but not turned or moved looks the same as before.

/** Row by row. */
export type Matrix3 = readonly [number, number, number, number, number, number, number, number, number];
type Vector3 = readonly [number, number, number];

export interface CanvasSize {
	width: number;
	height: number;
}

/** Degrees and canvas pixels. */
export interface ClipSpace {
	rotateX: number;
	rotateY: number;
	/** Away from the viewer. */
	depth: number;
}

/** What a camera layer says. Degrees, canvas pixels, millimetres. */
export interface CameraSettings {
	x: number;
	y: number;
	/** How far the camera has moved in from its standard place. */
	forward: number;
	/** Around the middle of the scene, still looking at it. */
	orbit: number;
	rise: number;
	pan: number;
	tilt: number;
	roll: number;
	/** On a 36 mm wide sensor. 50 is the standard. */
	lens: number;
	/** Blur of a layer twice as far away as the one in focus, in pixels. 0 is off. */
	blur: number;
	/** Depth that is sharp; 0 is the canvas itself. */
	focus: number;
}

export const STANDARD_LENS = 50;
export const STANDARD_CAMERA: CameraSettings = {
	x: 0,
	y: 0,
	forward: 0,
	orbit: 0,
	rise: 0,
	pan: 0,
	tilt: 0,
	roll: 0,
	lens: STANDARD_LENS,
	blur: 0,
	focus: 0,
};

/** A camera worked out for one frame. */
export interface Camera {
	canvas: CanvasSize;
	/** From the scene to the camera: turn, then the camera's place. */
	turn: Matrix3;
	position: Vector3;
	/** Canvas pixels per unit of x/z. */
	focal: number;
	blur: number;
	/** Distance from the camera that is sharp. */
	focusDistance: number;
}

const radians = (degrees: number) => (degrees * Math.PI) / 180;

export function multiply(a: Matrix3, b: Matrix3): Matrix3 {
	const at = (row: number, column: number) =>
		a[row * 3] * b[column] + a[row * 3 + 1] * b[column + 3] + a[row * 3 + 2] * b[column + 6];
	return [at(0, 0), at(0, 1), at(0, 2), at(1, 0), at(1, 1), at(1, 2), at(2, 0), at(2, 1), at(2, 2)];
}

export const apply = (m: Matrix3, [x, y, z]: Vector3): Vector3 => [
	m[0] * x + m[1] * y + m[2] * z,
	m[3] * x + m[4] * y + m[5] * z,
	m[6] * x + m[7] * y + m[8] * z,
];

const transpose = (m: Matrix3): Matrix3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

/** Null for a matrix that squashes everything flat: a clip seen exactly edge-on. */
export function invert(m: Matrix3): Matrix3 | null {
	const a = m[4] * m[8] - m[5] * m[7];
	const b = m[5] * m[6] - m[3] * m[8];
	const c = m[3] * m[7] - m[4] * m[6];
	const determinant = m[0] * a + m[1] * b + m[2] * c;
	const size = Math.max(...m.map(Math.abs));
	if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-9 * size) return null;
	const k = 1 / determinant;
	return [
		a * k,
		(m[2] * m[7] - m[1] * m[8]) * k,
		(m[1] * m[5] - m[2] * m[4]) * k,
		b * k,
		(m[0] * m[8] - m[2] * m[6]) * k,
		(m[2] * m[3] - m[0] * m[5]) * k,
		c * k,
		(m[1] * m[6] - m[0] * m[7]) * k,
		(m[0] * m[4] - m[1] * m[3]) * k,
	];
}

/** Positive tips the top away from the viewer. */
function turnX(degrees: number): Matrix3 {
	const [cos, sin] = [Math.cos(radians(degrees)), Math.sin(radians(degrees))];
	return [1, 0, 0, 0, cos, sin, 0, -sin, cos];
}

/** Positive takes the right-hand side away from the viewer. */
function turnY(degrees: number): Matrix3 {
	const [cos, sin] = [Math.cos(radians(degrees)), Math.sin(radians(degrees))];
	return [cos, 0, -sin, 0, 1, 0, sin, 0, cos];
}

/** Positive is clockwise. */
function turnZ(degrees: number): Matrix3 {
	const [cos, sin] = [Math.cos(radians(degrees)), Math.sin(radians(degrees))];
	return [cos, -sin, 0, sin, cos, 0, 0, 0, 1];
}

const longSide = ({ width, height }: CanvasSize) => Math.max(width, height);

/** How far the standard camera stands from the canvas. */
export const standardDistance = (canvas: CanvasSize) => (longSide(canvas) * STANDARD_LENS) / 36;

export function placeCamera({ settings = STANDARD_CAMERA, canvas }: { settings?: CameraSettings; canvas: CanvasSize }): Camera {
	const distance = standardDistance(canvas);
	// Going round to the right shows the scene from its right; rising shows it from above.
	const around = multiply(turnY(settings.orbit), turnX(settings.rise));
	const looking = multiply(multiply(around, multiply(turnY(-settings.pan), turnX(-settings.tilt))), turnZ(-settings.roll));
	return {
		canvas,
		turn: transpose(looking),
		position: apply(around, [settings.x, settings.y, settings.forward - distance]),
		focal: (longSide(canvas) * Math.max(1, settings.lens)) / 36,
		blur: Math.max(0, settings.blur),
		focusDistance: Math.max(1, distance - settings.forward + settings.focus),
	};
}

/** Closer to the camera than this is behind it. */
const NEAR = 1;

/** From a clip's own flat picture (canvas pixels) to the picture the camera takes. */
export interface Placement {
	/** (x, y, 1) on the flat canvas to (x * z, y * z, z) on the picture, z being the distance. */
	forward: Matrix3;
	/** The way back, or null when the clip is seen edge-on. */
	back: Matrix3 | null;
	/** Distance from the camera to the point the clip turns around. */
	distance: number;
	/** How much bigger than flat that point looks. 0 behind the camera. */
	scale: number;
}

export function placeClip({
	space,
	pivot,
	camera,
}: {
	space: ClipSpace;
	/** The point the clip turns around, in canvas pixels from the top left. */
	pivot: { x: number; y: number };
	camera: Camera;
}): Placement {
	const { width, height } = camera.canvas;
	const turn = multiply(camera.turn, multiply(turnX(space.rotateX), turnY(space.rotateY)));
	// The pivot as the camera sees it.
	const [x, y, distance] = apply(camera.turn, [
		pivot.x - width / 2 - camera.position[0],
		pivot.y - height / 2 - camera.position[1],
		space.depth - camera.position[2],
	]);
	const shift = apply(turn, [pivot.x, pivot.y, 0]);
	const seen: Matrix3 = [
		turn[0], turn[1], x - shift[0],
		turn[3], turn[4], y - shift[1],
		turn[6], turn[7], distance - shift[2],
	];
	const forward = multiply([camera.focal, 0, width / 2, 0, camera.focal, height / 2, 0, 0, 1], seen);
	return { forward, back: invert(forward), distance, scale: distance > NEAR ? camera.focal / distance : 0 };
}

/** Where a point of the flat canvas lands. Null behind the camera. */
export function project({ placement, x, y }: { placement: Placement; x: number; y: number }): { x: number; y: number } | null {
	const [u, v, z] = apply(placement.forward, [x, y, 1]);
	return z > NEAR ? { x: u / z, y: v / z } : null;
}

/**
 * The spot at `depth` that the camera sees at a point of the picture, for
 * dragging. Null when it looks along that plane or away from it.
 */
export function pointAtDepth({ camera, depth, x, y }: { camera: Camera; depth: number; x: number; y: number }): { x: number; y: number } | null {
	const { width, height } = camera.canvas;
	const ray = apply(transpose(camera.turn), [(x - width / 2) / camera.focal, (y - height / 2) / camera.focal, 1]);
	if (Math.abs(ray[2]) < 1e-3) return null;
	const reach = (depth - camera.position[2]) / ray[2];
	if (reach <= NEAR) return null;
	return { x: camera.position[0] + ray[0] * reach + width / 2, y: camera.position[1] + ray[1] * reach + height / 2 };
}
