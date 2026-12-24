// Level and loudness readings of a node that is playing. Everything is read on
// demand, so a meter nobody looks at costs nothing.

import { energyToLoudness, gatedLoudness, kWeighting } from "@/audio-analysis/loudness";

const LEVEL_WINDOW = 1024;
const LOUDNESS_WINDOW = 8192;
const STEP_SECONDS = 0.1;
const MOMENTARY_STEPS = 4;
const SHORT_TERM_STEPS = 30;

/** Linear levels over the last few hundredths of a second. */
export interface MeterReading {
	peakLeft: number;
	peakRight: number;
	rmsLeft: number;
	rmsRight: number;
}

export interface LoudnessReading {
	/** LUFS, or null while there is nothing to measure. */
	momentary: number | null;
	shortTerm: number | null;
	/** Since playback started. */
	integrated: number | null;
}

export const SILENT_READING: Readonly<MeterReading> = {
	peakLeft: 0,
	peakRight: 0,
	rmsLeft: 0,
	rmsRight: 0,
};

function analyserPair(context: BaseAudioContext, node: AudioNode, size: number) {
	const split = context.createChannelSplitter(2);
	const analysers = [0, 1].map((channel) => {
		const analyser = context.createAnalyser();
		analyser.fftSize = size;
		split.connect(analyser, channel);
		return analyser;
	});
	node.connect(split);
	return {
		analysers,
		disconnect: () => {
			node.disconnect(split);
			split.disconnect();
		},
	};
}

export class LevelTap {
	private readonly samples = new Float32Array(LEVEL_WINDOW);
	private readonly pair: ReturnType<typeof analyserPair>;

	constructor(context: BaseAudioContext, node: AudioNode) {
		this.pair = analyserPair(context, node, LEVEL_WINDOW);
	}

	read(): MeterReading {
		const [left, right] = this.pair.analysers.map((analyser) => {
			analyser.getFloatTimeDomainData(this.samples);
			let peak = 0;
			let sum = 0;
			for (const sample of this.samples) {
				peak = Math.max(peak, Math.abs(sample));
				sum += sample * sample;
			}
			return { peak, rms: Math.sqrt(sum / LEVEL_WINDOW) };
		});
		return { peakLeft: left.peak, peakRight: right.peak, rmsLeft: left.rms, rmsRight: right.rms };
	}

	dispose(): void {
		this.pair.disconnect();
	}
}

/** BS.1770 loudness of what is playing. Call `step` about every tenth of a second. */
export class LoudnessTap {
	private readonly samples = new Float32Array(LOUDNESS_WINDOW);
	private readonly pair: ReturnType<typeof analyserPair>;
	private readonly input: AudioNode;
	private readonly window: number;
	private steps: number[] = [];
	private blocks: number[] = [];

	constructor(
		context: BaseAudioContext,
		private readonly node: AudioNode,
	) {
		const [shelf, pass] = kWeighting(context.sampleRate).map(({ a, b }) =>
			context.createIIRFilter(b, [1, ...a]),
		);
		this.input = shelf;
		node.connect(shelf).connect(pass);
		this.pair = analyserPair(context, pass, LOUDNESS_WINDOW);
		this.window = Math.min(LOUDNESS_WINDOW, Math.round(context.sampleRate * STEP_SECONDS));
	}

	reset(): void {
		this.steps = [];
		this.blocks = [];
	}

	step(): void {
		let energy = 0;
		for (const analyser of this.pair.analysers) {
			analyser.getFloatTimeDomainData(this.samples);
			let sum = 0;
			for (let i = LOUDNESS_WINDOW - this.window; i < LOUDNESS_WINDOW; i++) {
				sum += this.samples[i] ** 2;
			}
			energy += sum / this.window;
		}
		this.steps.push(energy);
		if (this.steps.length > SHORT_TERM_STEPS) this.steps.shift();
		if (this.steps.length >= MOMENTARY_STEPS) this.blocks.push(this.mean(MOMENTARY_STEPS));
	}

	read(): LoudnessReading {
		if (this.steps.length < MOMENTARY_STEPS) {
			return { momentary: null, shortTerm: null, integrated: null };
		}
		return {
			momentary: energyToLoudness(this.mean(MOMENTARY_STEPS)),
			shortTerm: energyToLoudness(this.mean(SHORT_TERM_STEPS)),
			integrated: gatedLoudness(this.blocks),
		};
	}

	dispose(): void {
		this.node.disconnect(this.input);
		this.pair.disconnect();
	}

	private mean(count: number): number {
		const recent = this.steps.slice(-count);
		return recent.reduce((sum, energy) => sum + energy, 0) / recent.length;
	}
}
