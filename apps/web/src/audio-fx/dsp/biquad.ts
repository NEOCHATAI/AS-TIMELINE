// Filter design after Robert Bristow-Johnson's Audio EQ Cookbook.

export type BiquadType =
	| "lowpass"
	| "highpass"
	| "lowshelf"
	| "highshelf"
	| "peaking";

export interface BiquadCoefficients {
	b0: number;
	b1: number;
	b2: number;
	a1: number;
	a2: number;
}

export function designBiquad({
	type,
	frequency,
	sampleRate,
	gainDb = 0,
	q = Math.SQRT1_2,
}: {
	type: BiquadType;
	frequency: number;
	sampleRate: number;
	gainDb?: number;
	q?: number;
}): BiquadCoefficients {
	const safeFrequency = Math.min(Math.max(frequency, 1), sampleRate * 0.49);
	const w = (2 * Math.PI * safeFrequency) / sampleRate;
	const cos = Math.cos(w);
	const alpha = Math.sin(w) / (2 * q);
	const a = 10 ** (gainDb / 40);
	const shelf = 2 * Math.sqrt(a) * alpha;

	const normalise = (
		b0: number,
		b1: number,
		b2: number,
		a0: number,
		a1: number,
		a2: number,
	) => ({ b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 });

	switch (type) {
		case "lowpass":
			return normalise((1 - cos) / 2, 1 - cos, (1 - cos) / 2, 1 + alpha, -2 * cos, 1 - alpha);
		case "highpass":
			return normalise((1 + cos) / 2, -(1 + cos), (1 + cos) / 2, 1 + alpha, -2 * cos, 1 - alpha);
		case "peaking":
			return normalise(1 + alpha * a, -2 * cos, 1 - alpha * a, 1 + alpha / a, -2 * cos, 1 - alpha / a);
		case "lowshelf":
			return normalise(
				a * (a + 1 - (a - 1) * cos + shelf),
				2 * a * (a - 1 - (a + 1) * cos),
				a * (a + 1 - (a - 1) * cos - shelf),
				a + 1 + (a - 1) * cos + shelf,
				-2 * (a - 1 + (a + 1) * cos),
				a + 1 + (a - 1) * cos - shelf,
			);
		case "highshelf":
			return normalise(
				a * (a + 1 + (a - 1) * cos + shelf),
				-2 * a * (a - 1 + (a + 1) * cos),
				a * (a + 1 + (a - 1) * cos - shelf),
				a + 1 - (a - 1) * cos + shelf,
				2 * (a - 1 - (a + 1) * cos),
				a + 1 - (a - 1) * cos - shelf,
			);
	}
}

/** Gain of the filter at one frequency, for drawing curves and for tests. */
export function biquadMagnitude({
	coefficients: { b0, b1, b2, a1, a2 },
	frequency,
	sampleRate,
}: {
	coefficients: BiquadCoefficients;
	frequency: number;
	sampleRate: number;
}): number {
	const w = (2 * Math.PI * frequency) / sampleRate;
	const c1 = Math.cos(w);
	const s1 = Math.sin(w);
	const c2 = Math.cos(2 * w);
	const s2 = Math.sin(2 * w);
	const top = Math.hypot(b0 + b1 * c1 + b2 * c2, b1 * s1 + b2 * s2);
	const bottom = Math.hypot(1 + a1 * c1 + a2 * c2, a1 * s1 + a2 * s2);
	return top / bottom;
}

/** One filter over both channels. Changing coefficients keeps its state, so sweeps stay smooth. */
export class StereoBiquad {
	private c: BiquadCoefficients = { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };
	private l1 = 0;
	private l2 = 0;
	private r1 = 0;
	private r2 = 0;

	set(coefficients: BiquadCoefficients): void {
		this.c = coefficients;
	}

	reset(): void {
		this.l1 = this.l2 = this.r1 = this.r2 = 0;
	}

	process(left: Float32Array, right: Float32Array, start: number, end: number): void {
		const { b0, b1, b2, a1, a2 } = this.c;
		let { l1, l2, r1, r2 } = this;
		for (let i = start; i < end; i++) {
			const l = left[i];
			const lOut = b0 * l + l1;
			l1 = b1 * l - a1 * lOut + l2;
			l2 = b2 * l - a2 * lOut;
			left[i] = lOut;
			const r = right[i];
			const rOut = b0 * r + r1;
			r1 = b1 * r - a1 * rOut + r2;
			r2 = b2 * r - a2 * rOut;
			right[i] = rOut;
		}
		// Denormal numbers would make silence slow to process.
		this.l1 = Math.abs(l1) < 1e-20 ? 0 : l1;
		this.l2 = Math.abs(l2) < 1e-20 ? 0 : l2;
		this.r1 = Math.abs(r1) < 1e-20 ? 0 : r1;
		this.r2 = Math.abs(r2) < 1e-20 ? 0 : r2;
	}
}
