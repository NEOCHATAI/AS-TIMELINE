// Turns one clip into a continuous run of finished samples: read the file,
// clean it, change speed and pitch, then apply the clip's sound. Pieces join
// without gaps, wherever playback starts.

import {
	ClipProcessor,
	type ClipSound,
	latencyFrames,
	settleSeconds,
	tailSeconds,
} from "./clip-processor";
import { DenoiseSource, measureNoiseProfile, type NoiseProfile } from "./dsp/denoise";
import { resampleInto, resampleReach } from "./dsp/resample";
import type { SampleSource, StereoBlock } from "./dsp/sample-source";
import { TimeStretchSource } from "./dsp/time-stretch";

const CONTROL_FRAMES = 512;
const UNITY = 1e-9;

export interface ClipTiming {
	/** Timeline seconds the clip is heard between, crossfade handles included. */
	start: number;
	end: number;
	/** Timeline second of the clip's own start, which its fades and keyframes count from. */
	clipStart: number;
	/** Second in the recording for a time in seconds from the start of the clip. */
	sourceTimeAt: (clipTime: number) => number;
	/** Pitch change as a frequency ratio, when it differs from what the speed gives. */
	pitchRatio: number | null;
}

export interface ClipStreamOptions {
	timing: ClipTiming;
	sound: ClipSound;
	source: SampleSource;
	noise?: NoiseProfile;
	/** Output frames per second. */
	sampleRate: number;
}

/** The part of the recording a clip uses, in source frames. */
export function sourceRange({ timing, sampleRate }: { timing: ClipTiming; sampleRate: number }) {
	return {
		start: Math.max(0, Math.floor(timing.sourceTimeAt(timing.start - timing.clipStart) * sampleRate)),
		end: Math.ceil(timing.sourceTimeAt(timing.end - timing.clipStart) * sampleRate),
	};
}

export async function learnNoise({
	timing,
	source,
	onProgress,
}: {
	timing: ClipTiming;
	source: SampleSource;
	onProgress?: (progress: number) => void;
}): Promise<NoiseProfile> {
	return measureNoiseProfile({
		source,
		...sourceRange({ timing, sampleRate: source.sampleRate }),
		onProgress,
	});
}

export class ClipStream {
	readonly startFrame: number;
	/** First frame after the last sound, echoes included. */
	readonly endFrame: number;
	private readonly inputEndFrame: number;
	private readonly clipFrame: number;
	private readonly latency: number;
	private readonly source: SampleSource;
	private readonly positionAt: (frame: number) => number;
	private readonly unityOffset: number | null;
	private processor: ClipProcessor;
	private cursor: number;
	private input: StereoBlock = { left: new Float32Array(0), right: new Float32Array(0) };

	constructor(private readonly options: ClipStreamOptions) {
		const { timing, sound, sampleRate, noise } = options;
		this.startFrame = Math.round(timing.start * sampleRate);
		this.inputEndFrame = Math.round(timing.end * sampleRate);
		this.clipFrame = Math.round(timing.clipStart * sampleRate);
		this.latency = latencyFrames(sound.peak, sampleRate);
		this.endFrame = this.inputEndFrame + Math.ceil(tailSeconds(sound.peak) * sampleRate);
		this.cursor = this.startFrame;
		this.processor = new ClipProcessor(sound, sampleRate);

		const clean =
			noise && sound.peak.denoise > 0
				? new DenoiseSource(options.source, noise, sound.peak.denoise)
				: options.source;
		const rate = clean.sampleRate;
		if (timing.pitchRatio === null) {
			this.source = clean;
			this.positionAt = (frame) =>
				timing.sourceTimeAt(frame / sampleRate - timing.clipStart) * rate;
		} else {
			const pitch = timing.pitchRatio;
			const origin = timing.start - timing.clipStart;
			this.source = new TimeStretchSource(
				clean,
				(frame) => timing.sourceTimeAt(origin + frame / (rate * pitch)) * rate,
			);
			this.positionAt = (frame) => (frame / sampleRate - timing.start) * pitch * rate;
		}
		this.unityOffset = this.findUnityOffset();
	}

	dispose(): void {
		this.source.dispose();
	}

	/** Next frame `next` returns. */
	get position(): number {
		return this.cursor;
	}

	/** Continues from `frame`, with effects already settled as if the clip had been playing. */
	async seek(frame: number): Promise<void> {
		const { sound, sampleRate } = this.options;
		const target = Math.max(this.startFrame, Math.round(frame));
		const settle = Math.ceil(settleSeconds(sound.peak) * sampleRate) + this.latency;
		this.processor = new ClipProcessor(sound, sampleRate);
		this.cursor = Math.max(this.startFrame - this.latency, target - settle);
		while (this.cursor < target) {
			await this.render(Math.min(8192, target - this.cursor));
		}
	}

	/** The next frames, or null once the clip has rung out. */
	async next(length: number): Promise<{ frame: number; block: StereoBlock } | null> {
		const count = Math.min(length, this.endFrame - this.cursor);
		if (count <= 0) return null;
		const frame = this.cursor;
		return { frame, block: await this.render(count) };
	}

	private async render(length: number): Promise<StereoBlock> {
		const block = { left: new Float32Array(length), right: new Float32Array(length) };
		const first = this.cursor + this.latency;
		const from = Math.max(first, this.startFrame);
		const to = Math.min(first + length, this.inputEndFrame);
		if (to > from) await this.fill(block, from, to, from - first);
		this.processor.process(block, first - this.clipFrame, length);
		this.cursor += length;
		return block;
	}

	/** Same speed and sample rate: copy whole samples instead of interpolating. */
	private findUnityOffset(): number | null {
		const length = Math.max(1, this.inputEndFrame - this.startFrame);
		// Several, because a speed ramp can start at normal speed and average out to it.
		const probes = [0, CONTROL_FRAMES, ...[0.13, 0.31, 0.5, 0.67, 0.84, 1].map((part) => Math.round(length * part))];
		const [first, ...rest] = probes.map(
			(probe) => this.positionAt(this.startFrame + probe) - probe,
		);
		if (rest.some((offset) => Math.abs(offset - first) > UNITY * this.source.sampleRate * 100)) {
			return null;
		}
		// The nudge keeps exact half samples from rounding differently on each side of a cut.
		return Math.round(first - this.startFrame + 1e-4);
	}

	private async fill(block: StereoBlock, from: number, to: number, offset: number): Promise<void> {
		if (this.unityOffset !== null) {
			await this.source.read({
				start: from + this.unityOffset,
				length: to - from,
				target: { left: block.left.subarray(offset), right: block.right.subarray(offset) },
			});
			return;
		}
		// Control points sit on a fixed grid, so starting elsewhere gives the same samples.
		let frame = from;
		while (frame < to) {
			const gridStart = Math.floor(frame / CONTROL_FRAMES) * CONTROL_FRAMES;
			const end = Math.min(to, gridStart + CONTROL_FRAMES);
			const gridPosition = this.positionAt(gridStart);
			const ratio = (this.positionAt(gridStart + CONTROL_FRAMES) - gridPosition) / CONTROL_FRAMES;
			const position = gridPosition + (frame - gridStart) * ratio;
			const reach = resampleReach(ratio);
			const readFrom = Math.floor(position) - reach;
			const length = Math.ceil((end - frame) * ratio) + reach * 2 + 1;
			if (this.input.left.length < length) {
				this.input = { left: new Float32Array(length), right: new Float32Array(length) };
			}
			await this.source.read({ start: readFrom, length, target: this.input });
			resampleInto({
				inputs: [this.input.left.subarray(0, length), this.input.right.subarray(0, length)],
				outputs: [block.left, block.right],
				position: position - readFrom,
				ratio,
				start: offset + frame - from,
				end: offset + end - from,
			});
			frame = end;
		}
	}
}
