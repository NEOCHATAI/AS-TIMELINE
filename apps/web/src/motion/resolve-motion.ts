// Procedural entrance, exit and loop motion for any visual clip. A pure function
// of the clip's saved params and the time, so preview, scrubbing and export match.

import type { ParamValues } from "@/params";
import { combineMotion, getEdgeMotion, getLoopMotion } from "./presets";
import { STILL, type MotionState } from "./types";

export const TICKS_PER_SECOND = 120_000;

export function numberParam({
	params,
	key,
	fallback,
}: {
	params: ParamValues;
	key: string;
	fallback: number;
}): number {
	const value = params[key];
	return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** How long the entrance and exit really take: both always fit inside the clip. */
export function fitPhases({
	enter,
	exit,
	duration,
}: {
	enter: number;
	exit: number;
	duration: number;
}): { enter: number; exit: number } {
	const total = enter + exit;
	if (total <= duration || total <= 0) return { enter, exit };
	const squeeze = duration / total;
	return { enter: enter * squeeze, exit: exit * squeeze };
}

export function hasMotion({ params }: { params: ParamValues }): boolean {
	return Boolean(
		getEdgeMotion(params["motion.in"]) ||
			getEdgeMotion(params["motion.out"]) ||
			getLoopMotion(params["motion.loop"]),
	);
}

export function resolveMotion({
	params,
	localTime,
	duration,
	ticksPerSecond = TICKS_PER_SECOND,
}: {
	params: ParamValues;
	/** Ticks since the clip started. */
	localTime: number;
	/** The clip's length in ticks. */
	duration: number;
	ticksPerSecond?: number;
}): MotionState {
	const arriving = getEdgeMotion(params["motion.in"]);
	const leaving = getEdgeMotion(params["motion.out"]);
	const looping = getLoopMotion(params["motion.loop"]);
	if (!arriving && !leaving && !looping) return STILL;

	const seconds = Math.max(0, localTime) / ticksPerSecond;
	const total = Math.max(0.001, duration / ticksPerSecond);
	const chosen = (phase: "in" | "out", automatic: number) =>
		numberParam({ params, key: `motion.${phase}.duration`, fallback: 0 }) || automatic;
	const { enter, exit } = fitPhases({
		enter: arriving ? chosen("in", arriving.duration) : 0,
		exit: leaving ? chosen("out", leaving.duration) : 0,
		duration: total,
	});
	const intensity = (phase: string) =>
		numberParam({ params, key: `motion.${phase}.intensity`, fallback: 100 }) / 100;
	const seed = numberParam({ params, key: "motion.seed", fallback: 1 });

	let state: MotionState = STILL;
	if (looping) {
		const speed = numberParam({ params, key: "motion.loop.speed", fallback: 100 }) / 100;
		state = combineMotion(
			state,
			looping.at({
				seconds: seconds * speed,
				progress: Math.min(1, seconds / total),
				intensity: intensity("loop"),
				seed,
			}),
		);
	}
	if (arriving && seconds < enter) {
		state = combineMotion(
			state,
			arriving.at({ progress: seconds / enter, intensity: intensity("in"), seed }),
		);
	}
	if (leaving && seconds > total - exit) {
		state = combineMotion(
			state,
			leaving.at({
				progress: Math.max(0, (total - seconds) / exit),
				intensity: intensity("out"),
				seed: seed + 1,
			}),
		);
	}
	return state;
}

interface Placed {
	position: { x: number; y: number };
	scaleX: number;
	scaleY: number;
	rotate: number;
}

/** Moves a clip's transform by a motion state, keeping the origin point still. */
export function moveTransform<T extends Placed>({
	transform,
	motion,
	canvas,
	size,
}: {
	transform: T;
	motion: MotionState;
	canvas: { width: number; height: number };
	/** The clip's size on the canvas in pixels, before the motion. */
	size: { width: number; height: number };
}): T {
	const scaleX = motion.scale * motion.scaleX;
	const scaleY = motion.scale * motion.scaleY;
	const pinned = originShift({ motion, size, baseRotation: transform.rotate });
	return {
		...transform,
		position: {
			x: transform.position.x + motion.dx * canvas.width + pinned.x,
			y: transform.position.y + motion.dy * canvas.height + pinned.y,
		},
		scaleX: transform.scaleX * scaleX,
		scaleY: transform.scaleY * scaleY,
		rotate: transform.rotate + motion.rotate,
	};
}

/** How far the middle has to move so that the origin point doesn't, plus any move in the clip's own size. */
export function originShift({
	motion,
	size,
	baseRotation,
}: {
	motion: MotionState;
	size: { width: number; height: number };
	baseRotation: number;
}): { x: number; y: number } {
	const x = motion.originX * size.width;
	const y = motion.originY * size.height;
	const own = { x: motion.ownX * size.width, y: motion.ownY * size.height };
	if (x === 0 && y === 0) return own;
	const before = turn({ x, y, degrees: baseRotation });
	const after = turn({
		x: x * motion.scale * motion.scaleX,
		y: y * motion.scale * motion.scaleY,
		degrees: baseRotation + motion.rotate,
	});
	return { x: before.x - after.x + own.x, y: before.y - after.y + own.y };
}

function turn({ x, y, degrees }: { x: number; y: number; degrees: number }) {
	const angle = (degrees * Math.PI) / 180;
	const cos = Math.cos(angle);
	const sin = Math.sin(angle);
	return { x: x * cos - y * sin, y: x * sin + y * cos };
}

/**
 * Moves a rolling text's transform instead of its picture. Other motions move the
 * finished picture, which is no larger than the canvas; a roll can be much longer,
 * so it has to be drawn again where it is.
 */
export function settleRoll<T extends Placed>({
	transform,
	motion,
	canvas,
	size,
}: {
	transform: T;
	motion: MotionState | null;
	canvas: { width: number; height: number };
	/** The text's size before its own scale. */
	size: { width: number; height: number };
}): { transform: T; motion: MotionState | null } {
	if (!motion || (motion.ownX === 0 && motion.ownY === 0)) return { transform, motion };
	return {
		transform: {
			...transform,
			position: {
				x: transform.position.x + motion.dx * canvas.width + motion.ownX * size.width * transform.scaleX,
				y: transform.position.y + motion.dy * canvas.height + motion.ownY * size.height * transform.scaleY,
			},
		},
		motion: { ...motion, dx: 0, dy: 0, ownX: 0, ownY: 0 },
	};
}
