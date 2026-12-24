// Ready-made camera moves: from one place to another over the whole camera layer.

import { setChannel } from "@/animation";
import { getCurveHandlesForNormalizedCubicBezier } from "@/animation/curve-bridge";
import { buildGraphicParamPath } from "@/animation/graphic-param-channel";
import type { ElementAnimations, ScalarAnimationKey } from "@/animation/types";
import type { ParamValues } from "@/params";
import { generateUUID } from "@/utils/id";
import { type MediaTime, ZERO_MEDIA_TIME } from "@/wasm";
import { type CameraSettings, type CanvasSize, standardDistance } from "./camera";

export interface CameraMove {
	id: string;
	name: string;
	/** `far` is the distance from the standard camera to the canvas. */
	places(size: { far: number; width: number; height: number }): readonly [Partial<CameraSettings>, Partial<CameraSettings>];
}

export const CAMERA_MOVES: readonly CameraMove[] = [
	{ id: "push-in", name: "Push in", places: ({ far }) => [{ forward: 0 }, { forward: far * 0.35 }] },
	{ id: "pull-out", name: "Pull out", places: ({ far }) => [{ forward: far * 0.35 }, { forward: 0 }] },
	{ id: "orbit", name: "Orbit", places: () => [{ orbit: -28 }, { orbit: 28 }] },
	{ id: "slide", name: "Slide", places: ({ width }) => [{ x: -width * 0.22 }, { x: width * 0.22 }] },
	{ id: "rise", name: "Rise", places: ({ height }) => [{ y: height * 0.3, tilt: 6 }, { y: -height * 0.12, tilt: -3 }] },
	{ id: "fly-over", name: "Fly over", places: ({ far }) => [{ rise: 55, forward: -far * 0.25 }, { rise: 0, forward: 0 }] },
	{ id: "swoop", name: "Swoop", places: ({ far }) => [{ orbit: 50, rise: 24, forward: -far * 0.5, roll: -8 }, { orbit: 0, rise: 0, forward: 0, roll: 0 }] },
	{ id: "dolly-zoom", name: "Dolly zoom", places: ({ far }) => [{ forward: -far * 0.6, lens: 80 }, { forward: far * 0.4, lens: 30 }] },
];

/** Starts and ends gently. */
const EASE = [0.45, 0, 0.35, 1] as const;

function glide({ from, to, duration }: { from: number; to: number; duration: MediaTime }): ScalarAnimationKey[] {
	const key = (time: MediaTime, value: number): ScalarAnimationKey => ({ id: generateUUID(), time, value, segmentToNext: "bezier", tangentMode: "aligned" });
	const [leftKey, rightKey] = [key(ZERO_MEDIA_TIME, from), key(duration, to)];
	const handles = getCurveHandlesForNormalizedCubicBezier({ leftKey, rightKey, cubicBezier: [...EASE] });
	return handles ? [{ ...leftKey, rightHandle: handles.rightHandle }, { ...rightKey, leftHandle: handles.leftHandle }] : [leftKey, rightKey];
}

/** The camera layer's settings and keyframes for a move. Settings the move doesn't use keep their value. */
export function applyCameraMove({
	move,
	params,
	animations,
	duration,
	canvas,
}: {
	move: CameraMove;
	params: ParamValues;
	animations: ElementAnimations | undefined;
	duration: MediaTime;
	canvas: CanvasSize;
}): { params: ParamValues; animations: ElementAnimations | undefined } {
	let next = animations;
	const clear = new Set(CAMERA_MOVES.flatMap(({ places }) => places({ far: 1, width: 1, height: 1 }).flatMap((place) => Object.keys(place))));
	const settled: ParamValues = { ...params };
	for (const key of clear) {
		// A move replaces the one before it.
		if (next?.[buildGraphicParamPath({ paramKey: key })]) settled[key] = key === "lens" ? 50 : 0;
		next = setChannel({ animations: next, propertyPath: buildGraphicParamPath({ paramKey: key }), channel: undefined });
	}
	const [from, to] = move.places({ far: standardDistance(canvas), width: canvas.width, height: canvas.height });
	for (const [key, start] of Object.entries(from)) {
		const end = to[key as keyof CameraSettings] ?? start;
		settled[key] = end;
		next = setChannel({ animations: next, propertyPath: buildGraphicParamPath({ paramKey: key }), channel: { keys: glide({ from: start, to: end, duration }) } });
	}
	return { params: settled, animations: next };
}
