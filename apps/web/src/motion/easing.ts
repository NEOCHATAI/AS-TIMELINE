// Easing curves as plain functions of progress. 0 maps to 0 and 1 to 1 exactly,
// so an animation always lands where the still picture is.

export type Ease = (progress: number) => number;

const power =
	(exponent: number): Ease =>
	(p) =>
		p ** exponent;

const outOf =
	(easeIn: Ease): Ease =>
	(p) =>
		1 - easeIn(1 - p);

const inOutOf =
	(easeIn: Ease): Ease =>
	(p) =>
		p < 0.5 ? easeIn(p * 2) / 2 : 1 - easeIn((1 - p) * 2) / 2;

const sineIn: Ease = (p) => 1 - Math.cos((p * Math.PI) / 2);
const expoIn: Ease = (p) => (2 ** (10 * p) - 1) / 1023;
const backIn: Ease = (p) => 2.70158 * p ** 3 - 1.70158 * p ** 2;

const bounceOut: Ease = (p) => {
	const n = 7.5625;
	const d = 2.75;
	if (p < 1 / d) return n * p * p;
	if (p < 2 / d) return n * (p - 1.5 / d) ** 2 + 0.75;
	if (p < 2.5 / d) return n * (p - 2.25 / d) ** 2 + 0.9375;
	return n * (p - 2.625 / d) ** 2 + 0.984375;
};

/** A damped spring released at 0 that settles on 1. */
function spring({ damping, turns }: { damping: number; turns: number }): Ease {
	const omega = turns * 2 * Math.PI;
	const at = (p: number) =>
		1 - Math.exp(-damping * p) * (Math.cos(omega * p) + (damping / omega) * Math.sin(omega * p));
	// The tail is tiny but not zero; spread the difference so the end is exact.
	const rest = 1 - at(1);
	return (p) => at(p) + rest * p;
}

const elasticOut = spring({ damping: 7, turns: 2.6 });

const EASES = {
	linear: (p) => p,
	"sine-in": sineIn,
	"sine-out": outOf(sineIn),
	"sine-in-out": inOutOf(sineIn),
	"quad-in": power(2),
	"quad-out": outOf(power(2)),
	"quad-in-out": inOutOf(power(2)),
	"cubic-in": power(3),
	"cubic-out": outOf(power(3)),
	"cubic-in-out": inOutOf(power(3)),
	"quart-out": outOf(power(4)),
	"quint-out": outOf(power(5)),
	"quint-in-out": inOutOf(power(5)),
	"expo-in": expoIn,
	"expo-out": outOf(expoIn),
	"expo-in-out": inOutOf(expoIn),
	"back-in": backIn,
	"back-out": outOf(backIn),
	"back-in-out": inOutOf(backIn),
	spring: spring({ damping: 8, turns: 1.2 }),
	"spring-soft": spring({ damping: 6.5, turns: 0.8 }),
	elastic: elasticOut,
	bounce: bounceOut,
} as const satisfies Record<string, Ease>;

export type EaseName = keyof typeof EASES;

export const EASE_NAMES = Object.keys(EASES) as EaseName[];

export function isEaseName(value: unknown): value is EaseName {
	return typeof value === "string" && Object.hasOwn(EASES, value);
}

export function ease({ name, progress }: { name: EaseName; progress: number }): number {
	if (progress <= 0) return 0;
	if (progress >= 1) return 1;
	return EASES[name](progress);
}

/** Labels for the easing choices people see. */
export const EASE_OPTIONS: Array<{ value: EaseName; label: string }> = [
	{ value: "linear", label: "Linear" },
	{ value: "sine-out", label: "Gentle" },
	{ value: "cubic-out", label: "Smooth" },
	{ value: "expo-out", label: "Snappy" },
	{ value: "cubic-in-out", label: "Smooth both ends" },
	{ value: "expo-in-out", label: "Sharp both ends" },
	{ value: "back-out", label: "Overshoot" },
	{ value: "spring", label: "Spring" },
	{ value: "spring-soft", label: "Soft spring" },
	{ value: "elastic", label: "Elastic" },
	{ value: "bounce", label: "Bounce" },
];
