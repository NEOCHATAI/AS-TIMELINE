import type { PieceState } from "./types";

/** Canvas order: x' = a*x + c*y + e, y' = b*x + d*y + f. */
export type Matrix = readonly [number, number, number, number, number, number];

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

export function multiply(m: Matrix, n: Matrix): Matrix {
	if (m === IDENTITY) return n;
	if (n === IDENTITY) return m;
	return [
		m[0] * n[0] + m[2] * n[1],
		m[1] * n[0] + m[3] * n[1],
		m[0] * n[2] + m[2] * n[3],
		m[1] * n[2] + m[3] * n[3],
		m[0] * n[4] + m[2] * n[5] + m[4],
		m[1] * n[4] + m[3] * n[5] + m[5],
	];
}

/** Moves, turns, slants and scales around a point. */
export function aroundPoint({
	dx,
	dy,
	rotate = 0,
	skew = 0,
	scaleX = 1,
	scaleY = 1,
	x,
	y,
}: {
	dx: number;
	dy: number;
	rotate?: number;
	skew?: number;
	scaleX?: number;
	scaleY?: number;
	x: number;
	y: number;
}): Matrix {
	if (dx === 0 && dy === 0 && rotate === 0 && skew === 0 && scaleX === 1 && scaleY === 1) return IDENTITY;
	const angle = (rotate * Math.PI) / 180;
	const cos = Math.cos(angle);
	const sin = Math.sin(angle);
	const slant = Math.tan((skew * Math.PI) / 180);
	const a = cos * scaleX;
	const b = sin * scaleX;
	const c = (cos * slant - sin) * scaleY;
	const d = (sin * slant + cos) * scaleY;
	return [a, b, c, d, x + dx - a * x - c * y, y + dy - b * x - d * y];
}

export function stateMatrix({ state, em, x, y }: { state: PieceState; em: number; x: number; y: number }): Matrix {
	return aroundPoint({
		dx: state.x * em,
		dy: state.y * em,
		rotate: state.rotate,
		skew: state.skew,
		scaleX: state.scaleX,
		scaleY: state.scaleY,
		x,
		y,
	});
}

export function transformPoint({ matrix, x, y }: { matrix: Matrix; x: number; y: number }): { x: number; y: number } {
	return { x: matrix[0] * x + matrix[2] * y + matrix[4], y: matrix[1] * x + matrix[3] * y + matrix[5] };
}
