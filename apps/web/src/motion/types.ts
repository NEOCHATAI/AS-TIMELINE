/** How a clip differs from its own transform at one moment. */
export interface MotionState {
	/** Offset as a fraction of the canvas width / height. */
	dx: number;
	dy: number;
	/** Uniform scale, on top of the per-axis ones. */
	scale: number;
	scaleX: number;
	scaleY: number;
	/** Degrees, clockwise. */
	rotate: number;
	opacity: number;
	/** 0-100, same scale as the blur effect. */
	blur: number;
	/** The point that stays put, from the clip's middle: -0.5 is its left / top edge. */
	originX: number;
	originY: number;
	/** Offset as a fraction of the clip's own size, so a roll suits any length of text. */
	ownX: number;
	ownY: number;
}

export type MotionPhase = "in" | "out" | "loop";

/** `intensity` 1 is the designed amount, 0 is nothing. */
export interface EdgeMotionPreset {
	id: string;
	name: string;
	/** Seconds the move takes when the person hasn't chosen. */
	duration: number;
	/** 0 is off the screen (or hidden), 1 is the clip as placed. */
	at(args: { progress: number; intensity: number; seed: number }): Partial<MotionState>;
}

export interface LoopMotionPreset {
	id: string;
	name: string;
	/** It crosses the whole canvas, so a strength means nothing to it. */
	hasNoStrength?: boolean;
	/** `seconds` is already scaled by speed; `progress` runs 0-1 over the whole clip. */
	at(args: {
		seconds: number;
		progress: number;
		intensity: number;
		seed: number;
	}): Partial<MotionState>;
}

export const STILL: Readonly<MotionState> = Object.freeze({
	dx: 0,
	dy: 0,
	scale: 1,
	scaleX: 1,
	scaleY: 1,
	rotate: 0,
	opacity: 1,
	blur: 0,
	originX: 0,
	originY: 0,
	ownX: 0,
	ownY: 0,
});
