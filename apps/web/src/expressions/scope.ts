/** Everything a formula can see at one moment. Times are seconds on the formula's own clock. */
export interface ExpressionScope {
	time: number;
	/** The setting without the formula: its keyframes, or its plain value. */
	value: number;
	duration: number;
	fps: number;
	/** Tells settings apart, so the same shake on X and Y isn't the same movement. */
	seed: string;
	/** The setting without the formula, at another moment. */
	valueAtTime: (time: number) => number;
	/** When the first and last keyframes are; null with fewer than two. */
	keyframeRange: () => { first: number; last: number } | null;
}
