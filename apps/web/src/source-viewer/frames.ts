import { type MediaTime, mediaTimeFromSeconds } from "@/wasm";

/** Players report times a hair before the frame they show. */
const TOLERANCE = 0.01;

/** The frame on screen when a player says it is at `seconds`. */
export function frameAt({ seconds, fps }: { seconds: number; fps: number }): number {
	return Math.max(0, Math.floor(seconds * fps + TOLERANCE));
}

/** Where to send a player so it surely shows this frame: the middle of it. */
export function secondsOfFrame({ frame, fps }: { frame: number; fps: number }): number {
	return (frame + 0.5) / fps;
}

export function timeOfFrame({ frame, fps }: { frame: number; fps: number }): MediaTime {
	return mediaTimeFromSeconds({ seconds: frame / fps });
}

export function lastFrameOf({ seconds, fps }: { seconds: number; fps: number }): number {
	return Math.max(0, Math.ceil(seconds * fps - TOLERANCE) - 1);
}
