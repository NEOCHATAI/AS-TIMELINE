// Where a picture lies on the canvas, as a place, a size and a turn, and what
// becomes of that when something else moves it.

import type { Transform } from "@/rendering";
import { type Matrix, transformPoint } from "@/text/animation/matrix";

const DEGREES = 180 / Math.PI;
const TINY = 1e-9;

/** Positions count from the middle of the canvas. */
export function poseMatrix({ position, scaleX, scaleY, rotate }: Transform): Matrix {
	const angle = rotate / DEGREES;
	const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
	return [cos * scaleX, sin * scaleX, -sin * scaleY, cos * scaleY, position.x, position.y];
}

const area = ([a, b, c, d]: Matrix) => a * d - b * c;

/** Null for something squeezed to nothing: there is no way back from that. */
export function invertMatrix(matrix: Matrix): Matrix | null {
	const [a, b, c, d, x, y] = matrix;
	const size = area(matrix);
	if (!Number.isFinite(size) || Math.abs(size) < TINY) return null;
	return [d / size, -b / size, -c / size, a / size, (c * y - d * x) / size, (b * x - a * y) / size];
}

/** How much larger a matrix makes things, all directions together. */
export const growthOf = (matrix: Matrix): number => Math.sqrt(Math.abs(area(matrix)));

/** How far a matrix turns things, in degrees. */
export const turnOf = ([a, b]: Matrix): number => Math.atan2(b, a) * DEGREES;

/** Whether a matrix only moves, turns and scales evenly, so shapes keep their proportions. */
export function isEven(matrix: Matrix): boolean {
	const [a, b, c, d] = matrix;
	const slack = 1e-6 * Math.max(1, growthOf(matrix));
	return Math.abs(a - d) < slack && Math.abs(b + c) < slack;
}

/** The same direction as `angle`, written so that it is less than half a turn away from `near`. */
export const nearestTurn = ({ angle, near }: { angle: number; near: number }): number => angle + 360 * Math.round((near - angle) / 360);

/**
 * Moves a pose by a matrix. A picture can't be slanted, so where stretching meets
 * a turn it keeps its area and the direction of its own horizontal.
 */
export function carry({ by, pose }: { by: Matrix; pose: Transform }): Transform {
	const angle = pose.rotate / DEGREES;
	const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
	const right = { x: by[0] * cos + by[2] * sin, y: by[1] * cos + by[3] * sin };
	const down = { x: by[2] * cos - by[0] * sin, y: by[3] * cos - by[1] * sin };
	const width = Math.hypot(right.x, right.y);
	const isFlat = width < TINY;
	const turned = isFlat ? Math.atan2(-down.x, down.y) : Math.atan2(right.y, right.x);
	return {
		...pose,
		position: transformPoint({ matrix: by, x: pose.position.x, y: pose.position.y }),
		scaleX: isFlat ? 0 : pose.scaleX * width,
		scaleY: pose.scaleY * (isFlat ? Math.hypot(down.x, down.y) : area(by) / width),
		rotate: nearestTurn({ angle: turned * DEGREES, near: pose.rotate }),
	};
}

/** A distance on the canvas as the clip that is moved by `by` counts it. */
export function ownDistance({ by, x, y }: { by: Matrix; x: number; y: number }): { x: number; y: number } {
	const back = invertMatrix(by);
	return back ? { x: back[0] * x + back[2] * y, y: back[1] * x + back[3] * y } : { x: 0, y: 0 };
}
