import { Fft, hannWindow } from "./fft";

const VOICE_HZ = 108;

function frameSize(sampleRate: number): number {
	return 2 ** Math.round(Math.log2(sampleRate * 0.0215));
}

/** How far behind its input the robot voice comes out, in frames. */
export function robotLatency(sampleRate: number): number {
	return frameSize(sampleRate);
}

/** Drops the phase of every spectral frame, which pins the voice to one buzzing note. */
export class RobotVoice {
	readonly latency: number;
	private readonly fft: Fft;
	private readonly window: Float64Array;
	private readonly hop: number;
	private readonly real: Float64Array;
	private readonly imag: Float64Array;
	private readonly input: Float32Array;
	private readonly dryLeft: Float32Array;
	private readonly dryRight: Float32Array;
	private readonly output: Float32Array;
	private index = 0;
	private untilFrame: number;

	constructor({ sampleRate, amount }: { sampleRate: number; amount: number }) {
		const size = frameSize(sampleRate);
		this.latency = size;
		this.amount = amount;
		this.fft = new Fft(size);
		this.window = hannWindow(size);
		this.hop = Math.round(sampleRate / VOICE_HZ);
		this.untilFrame = this.hop;
		this.real = new Float64Array(size);
		this.imag = new Float64Array(size);
		this.input = new Float32Array(size);
		this.dryLeft = new Float32Array(size);
		this.dryRight = new Float32Array(size);
		this.output = new Float32Array(size);
	}

	private readonly amount: number;

	process(left: Float32Array, right: Float32Array, start: number, end: number): void {
		const size = this.latency;
		const { amount } = this;
		for (let i = start; i < end; i++) {
			const at = this.index;
			const dryLeft = this.dryLeft[at];
			const dryRight = this.dryRight[at];
			const wet = this.output[at];
			this.output[at] = 0;
			this.dryLeft[at] = left[i];
			this.dryRight[at] = right[i];
			this.input[at] = (left[i] + right[i]) * 0.5;
			left[i] = dryLeft + (wet - dryLeft) * amount;
			right[i] = dryRight + (wet - dryRight) * amount;
			this.index = at + 1 === size ? 0 : at + 1;
			if (--this.untilFrame === 0) {
				this.untilFrame = this.hop;
				this.renderFrame();
			}
		}
	}

	private renderFrame(): void {
		const { fft, window, real, imag, input, output, index, latency: size } = this;
		for (let i = 0; i < size; i++) {
			real[i] = input[(index + i) % size] * window[i];
			imag[i] = 0;
		}
		fft.forward(real, imag);
		for (let i = 0; i < size; i++) {
			real[i] = Math.hypot(real[i], imag[i]);
			imag[i] = 0;
		}
		fft.inverse(real, imag);
		const scale = (this.hop / (0.375 * size)) * 1.4;
		const half = size / 2;
		for (let i = 0; i < size; i++) {
			output[(index + i) % size] += real[(i + half) % size] * window[i] * scale;
		}
	}
}
