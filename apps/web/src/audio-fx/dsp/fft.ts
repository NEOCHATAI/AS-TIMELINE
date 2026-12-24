/** In-place radix-2 FFT for a fixed power-of-two size. */
export class Fft {
	readonly size: number;
	private readonly cos: Float64Array;
	private readonly sin: Float64Array;
	private readonly reversed: Uint32Array;

	constructor(size: number) {
		if (size < 2 || (size & (size - 1)) !== 0) {
			throw new Error(`FFT size must be a power of two, got ${size}`);
		}
		this.size = size;
		this.cos = new Float64Array(size / 2);
		this.sin = new Float64Array(size / 2);
		for (let i = 0; i < size / 2; i++) {
			this.cos[i] = Math.cos((2 * Math.PI * i) / size);
			this.sin[i] = Math.sin((2 * Math.PI * i) / size);
		}
		const bits = Math.log2(size);
		this.reversed = new Uint32Array(size);
		for (let i = 0; i < size; i++) {
			let value = 0;
			for (let bit = 0; bit < bits; bit++) {
				if (i & (1 << bit)) value |= 1 << (bits - 1 - bit);
			}
			this.reversed[i] = value;
		}
	}

	forward(real: Float64Array, imag: Float64Array): void {
		this.transform(real, imag, -1);
	}

	/** Includes the 1/N scale, so forward then inverse gives the input back. */
	inverse(real: Float64Array, imag: Float64Array): void {
		this.transform(real, imag, 1);
		const scale = 1 / this.size;
		for (let i = 0; i < this.size; i++) {
			real[i] *= scale;
			imag[i] *= scale;
		}
	}

	private transform(real: Float64Array, imag: Float64Array, sign: 1 | -1): void {
		const { size, cos, sin, reversed } = this;
		for (let i = 0; i < size; i++) {
			const j = reversed[i];
			if (j <= i) continue;
			const swapReal = real[i];
			const swapImag = imag[i];
			real[i] = real[j];
			imag[i] = imag[j];
			real[j] = swapReal;
			imag[j] = swapImag;
		}
		for (let half = 1; half < size; half *= 2) {
			const stride = size / (half * 2);
			for (let start = 0; start < size; start += half * 2) {
				for (let k = 0; k < half; k++) {
					const wr = cos[k * stride];
					const wi = sign * sin[k * stride];
					const a = start + k;
					const b = a + half;
					const tr = real[b] * wr - imag[b] * wi;
					const ti = real[b] * wi + imag[b] * wr;
					real[b] = real[a] - tr;
					imag[b] = imag[a] - ti;
					real[a] += tr;
					imag[a] += ti;
				}
			}
		}
	}
}

/** Periodic Hann window, which overlap-adds to a constant. */
export function hannWindow(size: number): Float64Array {
	return Float64Array.from(
		{ length: size },
		(_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size),
	);
}
