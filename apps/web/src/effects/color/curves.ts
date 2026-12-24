// Tone curves for the Curves effect: master, red, green and blue, each a few
// control points joined by a smooth curve that never overshoots.

export type CurvePoints = Array<[number, number]>;

export interface CurveSet {
	/** Master: applied after the three channel curves. */
	m: CurvePoints;
	r: CurvePoints;
	g: CurvePoints;
	b: CurvePoints;
}

export const CURVE_CHANNELS = ["m", "r", "g", "b"] as const;
export type CurveChannel = (typeof CURVE_CHANNELS)[number];

export const CURVE_SAMPLES = 256;
export const MAX_CURVE_POINTS = 12;

export const identityPoints = (): CurvePoints => [
	[0, 0],
	[1, 1],
];

export const identityCurves = (): CurveSet => ({
	m: identityPoints(),
	r: identityPoints(),
	g: identityPoints(),
	b: identityPoints(),
});

export const IDENTITY_CURVES_TEXT = JSON.stringify(identityCurves());

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Sorted, inside the box, one point per x, always with something at both ends. */
export function cleanPoints(points: unknown): CurvePoints {
	const list: CurvePoints = [];
	if (Array.isArray(points)) {
		for (const point of points) {
			if (!Array.isArray(point)) continue;
			const x = Number(point[0]);
			const y = Number(point[1]);
			if (Number.isFinite(x) && Number.isFinite(y)) list.push([clamp01(x), clamp01(y)]);
		}
	}
	list.sort((a, b) => a[0] - b[0]);
	const unique = list.filter((point, index) => index === 0 || point[0] - list[index - 1][0] > 1e-4);
	if (unique.length === 0) return identityPoints();
	if (unique.length === 1) {
		const [x, y] = unique[0];
		return [[x, y], [Math.min(1, x + 0.01), y]];
	}
	return unique.slice(0, MAX_CURVE_POINTS);
}

export function parseCurves(text: string): CurveSet {
	try {
		const raw = JSON.parse(text) as Partial<Record<CurveChannel, unknown>>;
		return {
			m: cleanPoints(raw.m),
			r: cleanPoints(raw.r),
			g: cleanPoints(raw.g),
			b: cleanPoints(raw.b),
		};
	} catch {
		return identityCurves();
	}
}

export function isIdentityPoints(points: CurvePoints): boolean {
	return points.every(([x, y]) => Math.abs(x - y) < 1e-4);
}

export function isIdentityCurves(curves: CurveSet): boolean {
	return CURVE_CHANNELS.every((channel) => isIdentityPoints(curves[channel]));
}

/**
 * The value of the curve at x. Monotone cubic (Fritsch-Carlson), so a curve
 * through rising points never dips or overshoots between them. Flat outside
 * the first and last point.
 */
export function evaluateCurve(points: CurvePoints, x: number): number {
	const n = points.length;
	if (x <= points[0][0]) return points[0][1];
	if (x >= points[n - 1][0]) return points[n - 1][1];

	const slopes: number[] = [];
	for (let i = 0; i < n - 1; i++) {
		slopes.push((points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0]));
	}
	const tangents: number[] = new Array(n).fill(0);
	tangents[0] = slopes[0];
	tangents[n - 1] = slopes[n - 2];
	for (let i = 1; i < n - 1; i++) {
		tangents[i] = slopes[i - 1] * slopes[i] <= 0 ? 0 : (slopes[i - 1] + slopes[i]) / 2;
	}
	for (let i = 0; i < n - 1; i++) {
		if (slopes[i] === 0) {
			tangents[i] = 0;
			tangents[i + 1] = 0;
			continue;
		}
		const a = tangents[i] / slopes[i];
		const b = tangents[i + 1] / slopes[i];
		const size = Math.hypot(a, b);
		if (size > 3) {
			tangents[i] = (3 * a * slopes[i]) / size;
			tangents[i + 1] = (3 * b * slopes[i]) / size;
		}
	}

	let i = 0;
	while (x > points[i + 1][0]) i++;
	const width = points[i + 1][0] - points[i][0];
	const t = (x - points[i][0]) / width;
	const t2 = t * t;
	const t3 = t2 * t;
	return (
		(2 * t3 - 3 * t2 + 1) * points[i][1] +
		(t3 - 2 * t2 + t) * width * tangents[i] +
		(-2 * t3 + 3 * t2) * points[i + 1][1] +
		(t3 - t2) * width * tangents[i + 1]
	);
}

/** 256 x RGBA: each channel curve followed by the master curve. */
export function bakeCurves(curves: CurveSet): Float32Array {
	const data = new Float32Array(CURVE_SAMPLES * 4);
	for (let i = 0; i < CURVE_SAMPLES; i++) {
		const x = i / (CURVE_SAMPLES - 1);
		const master = (value: number) => clamp01(evaluateCurve(curves.m, clamp01(value)));
		data[i * 4] = master(evaluateCurve(curves.r, x));
		data[i * 4 + 1] = master(evaluateCurve(curves.g, x));
		data[i * 4 + 2] = master(evaluateCurve(curves.b, x));
		data[i * 4 + 3] = 1;
	}
	return data;
}
