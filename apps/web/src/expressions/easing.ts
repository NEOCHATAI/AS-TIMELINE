const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

const EASINGS = {
	linear: (t: number) => t,
	ease: (t: number) => t * t * (3 - 2 * t),
	easeIn: (t: number) => t * t,
	easeOut: (t: number) => t * (2 - t),
};

export type EasingName = keyof typeof EASINGS;

/** Goes from `a` to `b` while `t` goes from `tMin` to `tMax`, and stays put outside. */
export function remap({
	easing,
	t,
	tMin,
	tMax,
	a,
	b,
}: {
	easing: EasingName;
	t: number;
	tMin: number;
	tMax: number;
	a: number;
	b: number;
}): number {
	if (tMin === tMax) return t < tMin ? a : b;
	return a + (b - a) * EASINGS[easing](clamp01((t - tMin) / (tMax - tMin)));
}

/** 0 to 1, dropping and bouncing like a ball. */
export function bounce(t: number): number {
	const x = clamp01(t);
	if (x < 1 / 2.75) return 7.5625 * x * x;
	if (x < 2 / 2.75) return 7.5625 * (x - 1.5 / 2.75) ** 2 + 0.75;
	if (x < 2.5 / 2.75) return 7.5625 * (x - 2.25 / 2.75) ** 2 + 0.9375;
	return 7.5625 * (x - 2.625 / 2.75) ** 2 + 0.984375;
}

/** 0 to 1, shooting past the end and springing back. */
export function elastic(t: number): number {
	const x = clamp01(t);
	if (x === 0 || x === 1) return x;
	return 2 ** (-10 * x) * Math.sin((x * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
}
