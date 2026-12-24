export type LottieEnd = "loop" | "hold" | "bounce";

/** Which frame shows after `seconds`. The last frame is `totalFrames - 1`. */
export function lottieFrame({
	seconds,
	speed,
	end,
	totalFrames,
	length,
}: {
	seconds: number;
	/** 1 is the animation's own speed. */
	speed: number;
	end: LottieEnd;
	totalFrames: number;
	/** Seconds one run lasts. */
	length: number;
}): number {
	const last = Math.max(0, totalFrames - 1);
	if (length <= 0 || last === 0) return 0;
	const runs = Math.max(0, (seconds * speed) / length);
	if (end === "hold") return Math.min(last, runs * totalFrames);
	if (end === "bounce") {
		const phase = runs % 2;
		return Math.min(last, (phase <= 1 ? phase : 2 - phase) * totalFrames);
	}
	return Math.min(last, (runs % 1) * totalFrames);
}
