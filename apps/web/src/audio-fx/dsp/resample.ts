// Windowed-sinc interpolation, for sample-rate conversion and speed changes.

const ZERO_CROSSINGS = 16;
const PHASES = 512;
const KAISER_BETA = 8.5;
/** Leaves room for the filter to roll off before the highest frequency. */
const PASSBAND = 0.96;

function besselI0(x: number): number {
	let sum = 1;
	let term = 1;
	for (let k = 1; k < 32; k++) {
		term *= (x / (2 * k)) ** 2;
		sum += term;
		if (term < 1e-12 * sum) break;
	}
	return sum;
}

const kernel = (() => {
	const table = new Float64Array(ZERO_CROSSINGS * PHASES + 2);
	for (let i = 0; i <= ZERO_CROSSINGS * PHASES; i++) {
		const x = i / PHASES;
		const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
		const window =
			besselI0(KAISER_BETA * Math.sqrt(1 - (x / ZERO_CROSSINGS) ** 2)) /
			besselI0(KAISER_BETA);
		table[i] = sinc * window;
	}
	return table;
})();

/** Input frames needed on each side of a position when reading `ratio` frames per output frame. */
export function resampleReach(ratio: number): number {
	return Math.ceil((ZERO_CROSSINGS * Math.max(1, ratio)) / PASSBAND) + 1;
}

/**
 * Fills output[start..end) by reading `input` at evenly spaced positions,
 * beginning at `position` and moving `ratio` frames each time.
 */
export function resampleInto({
	inputs,
	outputs,
	position,
	ratio,
	start,
	end,
}: {
	inputs: readonly Float32Array[];
	outputs: readonly Float32Array[];
	position: number;
	ratio: number;
	start: number;
	end: number;
}): void {
	const cutoff = PASSBAND * Math.min(1, 1 / Math.max(ratio, 1e-6));
	const reach = ZERO_CROSSINGS / cutoff;
	const step = cutoff * PHASES;
	for (let n = start; n < end; n++) {
		const at = position + (n - start) * ratio;
		const first = Math.max(0, Math.ceil(at - reach));
		const last = Math.min(inputs[0].length - 1, Math.floor(at + reach));
		let sum0 = 0;
		let sum1 = 0;
		for (let i = first; i <= last; i++) {
			const phase = Math.abs(i - at) * step;
			const index = phase | 0;
			const weight = kernel[index] + (kernel[index + 1] - kernel[index]) * (phase - index);
			sum0 += inputs[0][i] * weight;
			sum1 += inputs[1][i] * weight;
		}
		outputs[0][n] = sum0 * cutoff;
		outputs[1][n] = sum1 * cutoff;
	}
}
