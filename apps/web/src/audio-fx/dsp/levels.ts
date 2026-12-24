export const SILENCE_DB = -120;

export function dbToGain(db: number): number {
	return 10 ** (db / 20);
}

export function gainToDb(gain: number): number {
	return gain > 1e-6 ? 20 * Math.log10(gain) : SILENCE_DB;
}

export function clampNumber(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

export type FadeCurve = "smooth" | "linear" | "exponential" | "s-curve";

export const FADE_CURVES: Array<{ value: FadeCurve; label: string }> = [
	{ value: "smooth", label: "Smooth" },
	{ value: "linear", label: "Linear" },
	{ value: "s-curve", label: "S-curve" },
	{ value: "exponential", label: "Slow start" },
];

/**
 * Gain of a fade-in at `progress` 0..1; a fade-out reads it backwards.
 * "smooth" is the equal-power curve: two of them crossing keep the loudness.
 */
export function fadeGain({
	progress,
	curve,
}: {
	progress: number;
	curve: FadeCurve;
}): number {
	const x = clampNumber(progress, 0, 1);
	if (x === 0) return 0;
	if (x === 1) return 1;
	switch (curve) {
		case "linear":
			return x;
		case "s-curve":
			return x * x * (3 - 2 * x);
		case "exponential":
			// -60 dB to 0 dB in a straight line on a dB scale, meeting zero at the start.
			return (10 ** (3 * (x - 1)) - 0.001) / 0.999;
		default:
			return Math.sin((x * Math.PI) / 2);
	}
}

export interface PanMatrix {
	leftToLeft: number;
	rightToLeft: number;
	leftToRight: number;
	rightToRight: number;
}

/**
 * Stereo pan from -1 (left) to 1 (right). The far channel is folded into the
 * near one, so nothing disappears, and a centred voice keeps its power. At 0 it
 * is an exact pass-through.
 */
export function panMatrix(pan: number): PanMatrix {
	const amount = clampNumber(Math.abs(pan), 0, 1);
	if (amount === 0) {
		return { leftToLeft: 1, rightToLeft: 0, leftToRight: 0, rightToRight: 1 };
	}
	const near = Math.cos((amount * Math.PI) / 4);
	const folded = Math.sin((amount * Math.PI) / 4);
	const far = amount === 1 ? 0 : Math.cos((amount * Math.PI) / 2);
	return pan < 0
		? { leftToLeft: near, rightToLeft: folded, leftToRight: 0, rightToRight: far }
		: { leftToLeft: far, rightToLeft: 0, leftToRight: folded, rightToRight: near };
}
