// The way a clip goes while the shutter is open, in steps short enough to look
// like one smooth blur.

import type { Moment, Shutter } from "@/compositing/motion-blur";
import { invertMatrix, poseMatrix } from "@/compositing/pose";
import { apply, invert, type Matrix3, multiply as chain } from "@/space/camera";
import { multiply } from "@/text/animation/matrix";
import type { QuadTransformDescriptor } from "../compositor/types";

interface Point {
	x: number;
	y: number;
}

/** From the finished picture back to the clip's own flat one, at the borders between steps. Null: edge-on, or no size. */
export type MotionTrail = readonly (Matrix3 | null)[];

const FIRST_LOOK = 8;
/** Canvas pixels. Less movement than this can't be seen. */
const LEAST_TRAVEL = 0.5;
/** Canvas pixels a corner may move in one step, and how many steps there may be. */
const PREVIEW = { stride: 6, most: 16 };
const FINE = { stride: 2.5, most: 48 };

export function cornersOf({ centerX, centerY, width, height, rotationDegrees }: QuadTransformDescriptor): Point[] {
	const angle = (rotationDegrees * Math.PI) / 180;
	const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
	return [
		[-width, -height],
		[width, -height],
		[width, height],
		[-width, height],
	].map(([x, y]) => ({ x: centerX + (cos * x - sin * y) / 2, y: centerY + (sin * x + cos * y) / 2 }));
}

interface Stop {
	time: number;
	/** From the clip's flat picture, as it lies now, to the finished one at that time. */
	forward: Matrix3 | null;
	corners: (Point | null)[];
}

/** How far the fastest corner gets between two moments. */
const stepBetween = (a: Stop, b: Stop): number =>
	Math.max(
		0,
		...a.corners.map((from, index) => {
			const to = b.corners[index];
			return from && to ? Math.hypot(to.x - from.x, to.y - from.y) : 0;
		}),
	);

/**
 * A clip that jumps (a held keyframe, say) doesn't pass through what lies between:
 * only what happens on this side of the jump is seen.
 */
function withoutJumps({ stops, now }: { stops: Stop[]; now: number }): Stop[] {
	const steps = stops.slice(1).map((stop, index) => stepBetween(stops[index], stop));
	const longest = Math.max(...steps);
	const total = steps.reduce((sum, step) => sum + step, 0);
	if (steps.length < 2 || longest < LEAST_TRAVEL || longest < 2 * (total - longest)) return stops;
	const jump = steps.indexOf(longest);
	return withoutJumps({ stops: stops[jump + 1].time <= now ? stops.slice(jump + 1) : stops.slice(0, jump + 1), now });
}

/** Null when the clip stands still, so it is drawn as sharp and as fast as ever. */
export function motionTrail({
	shutter: { from, to, now, isPreview, momentAt },
	canvas,
	corners,
	place,
}: {
	shutter: Shutter;
	canvas: { width: number; height: number };
	/** Of everything that is drawn for the clip, on the flat canvas. */
	corners: readonly Point[];
	/** From the flat canvas to the finished picture. */
	place: (moment: Moment) => Matrix3;
}): MotionTrail | null {
	const back = invertMatrix(poseMatrix(momentAt(now).pose));
	if (!back || !(to > from)) return null;
	const [middleX, middleY] = [canvas.width / 2, canvas.height / 2];
	const stopAt = (time: number): Stop => {
		const moment = momentAt(time);
		// Poses count from the middle of the canvas, pictures from its corner.
		const [a, b, c, d, x, y] = multiply(poseMatrix(moment.pose), back);
		const moved: Matrix3 = [a, c, x + middleX - a * middleX - c * middleY, b, d, y + middleY - b * middleX - d * middleY, 0, 0, 1];
		const forward = chain(place(moment), moved);
		return {
			time,
			forward,
			corners: corners.map((corner) => {
				const [u, v, z] = apply(forward, [corner.x, corner.y, 1]);
				return z > 1e-6 ? { x: u / z, y: v / z } : null;
			}),
		};
	};
	const stopsBetween = ({ start, end, steps }: { start: number; end: number; steps: number }) =>
		Array.from({ length: steps + 1 }, (_, index) => stopAt(start + ((end - start) * index) / steps));

	const look = withoutJumps({ stops: stopsBetween({ start: from, end: to, steps: FIRST_LOOK }), now });
	const travel = look.slice(1).reduce((sum, stop, index) => sum + stepBetween(look[index], stop), 0);
	if (travel < LEAST_TRAVEL) return null;
	const { stride, most } = isPreview ? PREVIEW : FINE;
	const steps = Math.min(most, Math.ceil(travel / stride));
	const stops = steps < look.length ? look : stopsBetween({ start: look[0].time, end: look[look.length - 1].time, steps });
	return stops.map(({ forward }) => forward && invert(forward));
}
