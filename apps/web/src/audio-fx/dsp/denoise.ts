import { Fft, hannWindow } from "./fft";
import { SequentialSource, type SampleSource, type StereoBlock } from "./sample-source";

const PROFILE_SEGMENTS = 20;
const PROFILE_SEGMENT_SECONDS = 0.45;
/** The quiet moments a recording's noise is learned from. */
const NOISE_PERCENTILE = 0.2;
/** Mean of an exponential distribution over its 20th percentile. */
const PERCENTILE_TO_MEAN = 1 / -Math.log(1 - NOISE_PERCENTILE);
const WARM_UP_FRAMES = 8;
const OVERSUBTRACTION = 1.6;

export function denoiseFrameSize(sampleRate: number): number {
	return 2 ** Math.round(Math.log2(sampleRate * 0.0427));
}

/** Power of the background noise per frequency bin. */
export type NoiseProfile = Float64Array;

/** Power per bin of both channels together, from one complex transform. */
function stereoPower({
	real,
	imag,
	power,
}: {
	real: Float64Array;
	imag: Float64Array;
	power: Float64Array;
}): void {
	const size = real.length;
	for (let bin = 0; bin < power.length; bin++) {
		const mirror = (size - bin) % size;
		power[bin] =
			(real[bin] ** 2 + imag[bin] ** 2 + real[mirror] ** 2 + imag[mirror] ** 2) / 2;
	}
}

/** Learns the noise from short looks across the part of the source that is used. */
export async function measureNoiseProfile({
	source,
	start,
	end,
	onProgress,
}: {
	source: SampleSource;
	start: number;
	end: number;
	onProgress?: (progress: number) => void;
}): Promise<NoiseProfile> {
	const size = denoiseFrameSize(source.sampleRate);
	const hop = size / 2;
	const fft = new Fft(size);
	const window = hannWindow(size);
	const segment = Math.round(PROFILE_SEGMENT_SECONDS * source.sampleRate);
	const span = Math.max(size, end - start);
	const segments = Math.min(PROFILE_SEGMENTS, Math.max(1, Math.ceil(span / segment)));
	const target: StereoBlock = {
		left: new Float32Array(segment),
		right: new Float32Array(segment),
	};
	const real = new Float64Array(size);
	const imag = new Float64Array(size);
	const powers: Float64Array[] = [];

	for (let index = 0; index < segments; index++) {
		const at = Math.round(start + ((span - segment) * index) / Math.max(1, segments - 1));
		await source.read({ start: Math.max(0, at), length: segment, target });
		for (let offset = 0; offset + size <= segment; offset += hop) {
			let energy = 0;
			for (let i = 0; i < size; i++) {
				real[i] = target.left[offset + i] * window[i];
				imag[i] = target.right[offset + i] * window[i];
				energy += real[i] ** 2 + imag[i] ** 2;
			}
			// Digital silence says nothing about the room.
			if (energy < 1e-10) continue;
			fft.forward(real, imag);
			const power = new Float64Array(size / 2 + 1);
			stereoPower({ real, imag, power });
			powers.push(power);
		}
		onProgress?.((index + 1) / segments);
	}

	const profile = new Float64Array(size / 2 + 1);
	if (powers.length === 0) return profile;
	const column = new Float64Array(powers.length);
	for (let bin = 0; bin < profile.length; bin++) {
		for (let i = 0; i < powers.length; i++) column[i] = powers[i][bin];
		column.sort();
		profile[bin] =
			column[Math.floor((powers.length - 1) * NOISE_PERCENTILE)] * PERCENTILE_TO_MEAN;
	}
	return profile;
}

/**
 * Spectral noise reduction with a decision-directed Wiener gain, which follows
 * the voice without the watery artefacts of plain subtraction.
 */
export class DenoiseSource extends SequentialSource {
	readonly sampleRate: number;
	private readonly size: number;
	private readonly hop: number;
	private readonly fft: Fft;
	private readonly window: Float64Array;
	private readonly real: Float64Array;
	private readonly imag: Float64Array;
	private readonly power: Float64Array;
	private readonly gains: Float64Array;
	private readonly smooth: Float64Array;
	private readonly clean: Float64Array;
	private readonly input: StereoBlock;
	private readonly overlapLeft: Float64Array;
	private readonly overlapRight: Float64Array;
	private readonly floor: number;
	private frame = 0;

	constructor(
		private readonly source: SampleSource,
		private readonly profile: NoiseProfile,
		/** 0 to 1. */
		amount: number,
	) {
		super();
		this.sampleRate = source.sampleRate;
		this.size = denoiseFrameSize(source.sampleRate);
		this.hop = this.size / 4;
		this.fft = new Fft(this.size);
		this.window = hannWindow(this.size).map(Math.sqrt);
		this.real = new Float64Array(this.size);
		this.imag = new Float64Array(this.size);
		const bins = this.size / 2 + 1;
		this.power = new Float64Array(bins);
		this.gains = new Float64Array(bins);
		this.smooth = new Float64Array(bins);
		this.clean = new Float64Array(bins);
		this.input = { left: new Float32Array(this.size), right: new Float32Array(this.size) };
		this.overlapLeft = new Float64Array(this.size);
		this.overlapRight = new Float64Array(this.size);
		this.floor = 10 ** ((-6 - amount * 24) / 20);
		this.strength = amount * OVERSUBTRACTION;
	}

	private readonly strength: number;

	dispose(): void {
		this.source.dispose();
	}

	protected async begin(start: number): Promise<number> {
		// Frames sit on a fixed grid, so preview and export hear the same thing.
		const first = Math.floor(start / this.hop);
		this.frame = first - WARM_UP_FRAMES;
		this.overlapLeft.fill(0);
		this.overlapRight.fill(0);
		this.clean.fill(0);
		while (this.frame < first) await this.renderFrame();
		return first * this.hop;
	}

	protected async advance(): Promise<void> {
		await this.renderFrame();
		const { hop } = this;
		this.append(
			Float32Array.from(this.finished.left.subarray(0, hop)),
			Float32Array.from(this.finished.right.subarray(0, hop)),
		);
	}

	private readonly finished = {
		left: new Float64Array(0),
		right: new Float64Array(0),
	};

	/** Renders the frame whose last hop of overlap completes [frame * hop, +hop). */
	private async renderFrame(): Promise<void> {
		const { size, hop, window, real, imag, input } = this;
		const start = this.frame * hop;
		await this.source.read({ start, length: size, target: input });
		for (let i = 0; i < size; i++) {
			real[i] = input.left[i] * window[i];
			imag[i] = input.right[i] * window[i];
		}
		this.fft.forward(real, imag);
		stereoPower({ real, imag, power: this.power });
		this.updateGains();
		for (let bin = 0; bin < this.gains.length; bin++) {
			const gain = this.gains[bin];
			real[bin] *= gain;
			imag[bin] *= gain;
			const mirror = size - bin;
			if (bin === 0 || mirror === bin) continue;
			real[mirror] *= gain;
			imag[mirror] *= gain;
		}
		this.fft.inverse(real, imag);
		// Squared Hann at 75% overlap adds up to 2.
		for (let i = 0; i < size; i++) {
			this.overlapLeft[i] += (real[i] * window[i]) / 2;
			this.overlapRight[i] += (imag[i] * window[i]) / 2;
		}
		this.finished.left = this.overlapLeft.slice(0, hop);
		this.finished.right = this.overlapRight.slice(0, hop);
		this.overlapLeft.copyWithin(0, hop);
		this.overlapRight.copyWithin(0, hop);
		this.overlapLeft.fill(0, size - hop);
		this.overlapRight.fill(0, size - hop);
		this.frame++;
	}

	private updateGains(): void {
		const { power, profile, clean, smooth, gains, floor, strength } = this;
		const bins = power.length;
		for (let bin = 0; bin < bins; bin++) {
			const noise = profile[bin] * strength + 1e-14;
			const posterior = power[bin] / noise;
			const prior = 0.96 * (clean[bin] / noise) + 0.04 * Math.max(0, posterior - 1);
			const gain = Math.max(floor, prior / (1 + prior));
			smooth[bin] = gain;
			clean[bin] = gain * gain * power[bin];
		}
		for (let bin = 0; bin < bins; bin++) {
			const below = smooth[Math.max(0, bin - 1)];
			const above = smooth[Math.min(bins - 1, bin + 1)];
			gains[bin] = below * 0.25 + smooth[bin] * 0.5 + above * 0.25;
		}
	}
}
