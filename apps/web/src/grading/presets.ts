// One-click grades. Each is a small stack of the same effects the Color
// workspace edits, so a look is a starting point, never a dead end.

import type { ParamValues } from "@/params";

export interface GradeStep {
	type: string;
	params: ParamValues;
}

export interface GradePreset {
	id: string;
	name: string;
	group: "Natural" | "Film" | "Mood" | "Bold" | "Mono";
	steps: GradeStep[];
}

type Point = [number, number];
const line: Point[] = [[0, 0], [1, 1]];

const curves = ({ m = line, r = line, g = line, b = line }: Partial<Record<"m" | "r" | "g" | "b", Point[]>>): GradeStep => ({
	type: "curves",
	params: { curves: JSON.stringify({ m, r, g, b }) },
});
const basic = (params: ParamValues): GradeStep => ({ type: "grade-basic", params });
const wheels = (params: ParamValues): GradeStep => ({ type: "color-wheels", params });
const vignette = (amount: number): GradeStep => ({ type: "vignette-pro", params: { amount, midpoint: 45, roundness: 30, feather: 70 } });
const grain = (amount: number): GradeStep => ({ type: "film-grain-pro", params: { amount, size: 28 } });

const softS: Point[] = [[0, 0], [0.25, 0.2], [0.75, 0.81], [1, 1]];
const hardS: Point[] = [[0, 0], [0.25, 0.14], [0.75, 0.88], [1, 1]];
const faded: Point[] = [[0, 0.09], [0.28, 0.25], [0.75, 0.78], [1, 0.95]];

export const GRADE_PRESETS: GradePreset[] = [
	{ id: "clean", name: "Clean", group: "Natural", steps: [basic({ contrast: 12, highlights: -14, shadows: 14, vibrance: 14 })] },
	{ id: "bright-airy", name: "Bright & Airy", group: "Natural", steps: [basic({ exposure: 0.35, contrast: -10, highlights: -22, shadows: 34, temperature: 6, vibrance: 10 })] },
	{ id: "skin-glow", name: "Skin Glow", group: "Natural", steps: [basic({ temperature: 10, tint: 4, exposure: 0.15, highlights: -18, shadows: 18, vibrance: 12 }), curves({ m: softS })] },
	{ id: "true-contrast", name: "True Contrast", group: "Natural", steps: [curves({ m: hardS }), basic({ vibrance: 8 })] },
	{ id: "outdoor-pop", name: "Outdoor Pop", group: "Natural", steps: [basic({ contrast: 18, highlights: -26, shadows: 20, vibrance: 38, temperature: 4 })] },

	{ id: "gold-reel", name: "Gold Reel", group: "Film", steps: [curves({ m: faded, r: [[0, 0.02], [0.5, 0.54], [1, 1]], b: [[0, 0.05], [0.5, 0.45], [1, 0.9]] }), basic({ saturation: 92 }), grain(22)] },
	{ id: "cool-stock", name: "Cool Stock", group: "Film", steps: [curves({ m: faded, r: [[0, 0], [0.5, 0.47], [1, 0.97]], g: [[0, 0.02], [0.5, 0.51], [1, 1]], b: [[0, 0.07], [0.5, 0.53], [1, 0.96]] }), basic({ saturation: 88 }), grain(18)] },
	{ id: "super-eight", name: "Super Eight", group: "Film", steps: [basic({ temperature: 22, contrast: 14, saturation: 84 }), curves({ m: [[0, 0.11], [0.3, 0.29], [0.75, 0.82], [1, 0.96]] }), vignette(48), grain(48)] },
	{ id: "print", name: "Theatre Print", group: "Film", steps: [curves({ m: hardS }), wheels({ shHue: 200, shAmt: 14, hiHue: 42, hiAmt: 12 }), basic({ saturation: 94 })] },
	{ id: "nineties", name: "Nineties Tape", group: "Film", steps: [basic({ contrast: -8, saturation: 118, temperature: -6, tint: 8 }), curves({ m: faded }), grain(30)] },

	{ id: "teal-gold", name: "Teal & Gold", group: "Mood", steps: [wheels({ shHue: 192, shAmt: 34, hiHue: 38, hiAmt: 24 }), basic({ contrast: 14, vibrance: 10 })] },
	{ id: "blue-hour", name: "Blue Hour", group: "Mood", steps: [basic({ temperature: -34, exposure: -0.3, contrast: 10, saturation: 86 }), wheels({ shHue: 222, shAmt: 26, hiHue: 210, hiAmt: 8 }), vignette(34)] },
	{ id: "golden-hour", name: "Golden Hour", group: "Mood", steps: [basic({ temperature: 32, tint: 6, highlights: -14, shadows: 10 }), wheels({ hiHue: 36, hiAmt: 22, shHue: 18, shAmt: 8 })] },
	{ id: "overcast", name: "Overcast", group: "Mood", steps: [basic({ temperature: -10, contrast: -14, saturation: 66 }), curves({ m: faded })] },
	{ id: "storm", name: "Storm", group: "Mood", steps: [basic({ exposure: -0.25, contrast: 26, saturation: 58, temperature: -14 }), wheels({ shHue: 210, shAmt: 18 }), vignette(52)] },
	{ id: "forest", name: "Deep Forest", group: "Mood", steps: [wheels({ shHue: 158, shAmt: 24, mdHue: 96, mdAmt: 8, hiHue: 48, hiAmt: 14 }), basic({ contrast: 12, saturation: 86 })] },
	{ id: "desert", name: "Desert Heat", group: "Mood", steps: [basic({ temperature: 40, contrast: 20, saturation: 88 }), wheels({ shHue: 14, shAmt: 18, hiHue: 44, hiAmt: 20 })] },

	{ id: "neon-night", name: "Neon Night", group: "Bold", steps: [wheels({ shHue: 256, shAmt: 40, hiHue: 326, hiAmt: 22 }), basic({ contrast: 24, vibrance: 34, exposure: -0.1 })] },
	{ id: "gaming", name: "Arcade", group: "Bold", steps: [basic({ contrast: 28, vibrance: 52, shadows: 16, highlights: -10 })] },
	{ id: "acid", name: "Acid Wash", group: "Bold", steps: [curves({ r: [[0, 0.06], [0.5, 0.42], [1, 1]], g: [[0, 0], [0.5, 0.6], [1, 0.95]], b: [[0, 0.16], [0.5, 0.5], [1, 0.82]] }), basic({ contrast: 16 })] },
	{ id: "bleach", name: "Bleach", group: "Bold", steps: [basic({ contrast: 46, saturation: 42, highlights: 14 })] },
	{ id: "cyber", name: "Cyberline", group: "Bold", steps: [wheels({ shHue: 186, shAmt: 38, mdHue: 300, mdAmt: 16, hiHue: 316, hiAmt: 18 }), basic({ contrast: 18, vibrance: 22 }), vignette(30)] },

	{ id: "mono", name: "Mono", group: "Mono", steps: [basic({ saturation: 0, contrast: 14 })] },
	{ id: "noir", name: "Noir", group: "Mono", steps: [basic({ saturation: 0, contrast: 52, blacks: -22 }), vignette(56), grain(26)] },
	{ id: "silver", name: "Silver Print", group: "Mono", steps: [basic({ saturation: 0 }), curves({ m: faded }), wheels({ shHue: 214, shAmt: 8, hiHue: 40, hiAmt: 6 }), grain(20)] },
	{ id: "sepia-tone", name: "Old Letter", group: "Mono", steps: [basic({ saturation: 0, contrast: 8 }), wheels({ shHue: 24, shAmt: 22, mdHue: 34, mdAmt: 20, hiHue: 44, hiAmt: 20 }), vignette(40)] },
];

/** The order a grade is built in, whatever order its tools were touched in. */
export const GRADE_ORDER = [
	"grade-basic",
	"levels",
	"curves",
	"color-wheels",
	"hsl-secondary",
	"channel-mixer",
	"look",
	"filmic",
	"tint-map",
	"vignette-pro",
	"film-grain-pro",
];
