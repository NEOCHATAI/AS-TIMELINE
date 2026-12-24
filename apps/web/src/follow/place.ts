// Between a spot in a clip's footage and the same spot on the canvas, with
// everything that moves the picture in between: steadying, the fit to the
// canvas, the clip's own position, keyframes and motion presets.

import { carry } from "@/compositing/pose";
import { applyMotion } from "@/motion/apply";
import { buildTransformFromParams } from "@/rendering";
import { resolveTransformAtTime } from "@/rendering/animation-values";
import type { Matrix } from "@/text/animation/matrix";
import type { ClipStabilizer, VideoElement } from "@/timeline";
import type { Correction } from "@/tracking/stabilization-data";
import { correctionAt } from "@/tracking/stabilize";

export interface Size {
	width: number;
	height: number;
}

export interface Point {
	x: number;
	y: number;
}

/** How the footage lies on the canvas at one moment. */
export interface Placement {
	/** From 0..1 fractions of the filmed picture to canvas pixels, from the canvas's middle. */
	toCanvas: (at: Point) => Point;
	toFootage: (at: Point) => Point;
	/** From fractions of the filmed picture to fractions of the clip's picture, after steadying. */
	toPicture: (at: Point) => Point;
	/** How much steadying enlarges and turns the picture. */
	steady: { scale: number; rotation: number };
	/** Canvas pixels per pixel of the picture. */
	scale: number;
	/** Degrees, clockwise. */
	rotation: number;
}

export const turn = ({ x, y }: Point, degrees: number): Point => {
	const angle = (degrees * Math.PI) / 180;
	return { x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) };
};

/** What steadying does to the frame at a moment of the file. */
export const steadyingAt = ({ stabilizer, fileSeconds }: { stabilizer: ClipStabilizer | undefined; fileSeconds: number }): Correction =>
	stabilizer ? correctionAt({ stabilization: stabilizer.solved, time: fileSeconds }) : { dx: 0, dy: 0, rotation: 0, scale: 1 };

/** Where a spot of the filmed picture lies after steadying. Both are fractions of the picture. */
export function afterSteadying({ at: { x, y }, picture, steady }: { at: Point; picture: Size; steady: Correction }): Point {
	const turned = turn({ x: (x - 0.5) * picture.width, y: (y - 0.5) * picture.height }, steady.rotation);
	return {
		x: 0.5 + (turned.x * steady.scale) / picture.width + steady.dx,
		y: 0.5 + (turned.y * steady.scale) / picture.height + steady.dy,
	};
}

export function placeFootage({
	clip,
	picture,
	canvas,
	localTime,
	fileSeconds,
	by,
}: {
	clip: VideoElement;
	/** Size of the filmed picture. */
	picture: Size;
	canvas: Size;
	/** Ticks since the clip started. */
	localTime: number;
	fileSeconds: number;
	/** What the clip it moves with does to it at this moment. */
	by?: Matrix | null;
}): Placement {
	const { transform: own } = applyMotion({
		state: {
			transform: resolveTransformAtTime({
				baseTransform: buildTransformFromParams({ params: clip.params }),
				animations: clip.animations,
				localTime,
			}),
			opacity: 1,
			effectPasses: [],
		},
		params: clip.params,
		localTime,
		duration: clip.duration,
		canvas,
		source: picture,
	});
	const transform = by ? carry({ by, pose: own }) : own;
	const steady = steadyingAt({ stabilizer: clip.stabilizer, fileSeconds });
	const fit = Math.min(canvas.width / picture.width, canvas.height / picture.height);
	const [scaleX, scaleY] = [fit * transform.scaleX, fit * transform.scaleY];

	const toPicture = (at: Point) => afterSteadying({ at, picture, steady });
	const fromPicture = ({ x, y }: Point): Point => {
		const back = turn(
			{ x: (x - 0.5 - steady.dx) * picture.width, y: (y - 0.5 - steady.dy) * picture.height },
			-steady.rotation,
		);
		return { x: 0.5 + back.x / steady.scale / picture.width, y: 0.5 + back.y / steady.scale / picture.height };
	};
	return {
		toPicture,
		steady,
		toCanvas: (at) => {
			const { x, y } = toPicture(at);
			const placed = turn({ x: (x - 0.5) * picture.width * scaleX, y: (y - 0.5) * picture.height * scaleY }, transform.rotate);
			return { x: placed.x + transform.position.x, y: placed.y + transform.position.y };
		},
		toFootage: ({ x, y }) => {
			const back = turn({ x: x - transform.position.x, y: y - transform.position.y }, -transform.rotate);
			return fromPicture({ x: 0.5 + back.x / scaleX / picture.width, y: 0.5 + back.y / scaleY / picture.height });
		},
		scale: Math.sqrt(Math.abs(scaleX * scaleY)) * steady.scale,
		rotation: transform.rotate + steady.rotation * Math.sign(scaleX * scaleY || 1),
	};
}
