// The sound of one clip: cleanup, tone, dynamics, volume, space and pan, in
// that order. Preview and export both run exactly this code.

import { designBiquad, StereoBiquad, type BiquadType } from "./dsp/biquad";
import { applyDrive, Compressor, DeEsser, NoiseGate } from "./dsp/dynamics";
import { panMatrix, type PanMatrix } from "./dsp/levels";
import { RobotVoice, robotLatency } from "./dsp/robot";
import type { StereoBlock } from "./dsp/sample-source";
import { Echo, echoTailSeconds, Reverb, reverbTailSeconds } from "./dsp/space";
import type { AudioFxSettings } from "./params";

/** Settings are re-read this often and ramped in between (about a millisecond). */
const BLOCK = 64;
const EQ_LOW_HZ = 120;
const EQ_HIGH_HZ = 8000;
const EQ_MID_Q = 0.9;
/** Two stages with these make one 24 dB/octave Butterworth cut. */
const CUT_Q = [0.5412, 1.3066];

export interface ClipSound {
	/** Settings at a time in seconds from the start of the clip. */
	fxAt: (clipTime: number) => AudioFxSettings;
	/** Volume, fades and crossfades together, as a linear gain. */
	gainAt: (clipTime: number) => number;
	/** True when fxAt gives the same answer at every time. */
	isStatic: boolean;
	/** The strongest value each setting reaches, to know which stages are needed. */
	peak: AudioFxSettings;
}

/** Seconds of sound that go on after the clip stops feeding it. */
export function tailSeconds(peak: AudioFxSettings): number {
	return (
		(peak.reverb.mix > 0 ? reverbTailSeconds(peak.reverb.size) : 0) +
		(peak.delay.mix > 0 ? echoTailSeconds(peak.delay) : 0)
	);
}

/** Seconds of earlier sound needed for effects to settle when starting mid-clip. */
export function settleSeconds(peak: AudioFxSettings): number {
	const dynamics = peak.compressor || peak.gate || peak.deEsser > 0 ? 0.5 : 0;
	const isFiltered =
		peak.lowCut !== null ||
		peak.highCut !== null ||
		peak.eqLow !== 0 ||
		peak.eqMid !== 0 ||
		peak.eqHigh !== 0;
	return Math.max(dynamics, isFiltered ? 0.05 : 0, Math.min(3, tailSeconds(peak)));
}

export function latencyFrames(peak: AudioFxSettings, sampleRate: number): number {
	return peak.robot > 0 ? robotLatency(sampleRate) : 0;
}

class Filter {
	private readonly biquad = new StereoBiquad();
	private frequency = Number.NaN;
	private gainDb = Number.NaN;

	constructor(
		private readonly type: BiquadType,
		private readonly sampleRate: number,
		private readonly q?: number,
	) {}

	run(block: StereoBlock, start: number, end: number, frequency: number, gainDb = 0): void {
		if (frequency !== this.frequency || gainDb !== this.gainDb) {
			this.frequency = frequency;
			this.gainDb = gainDb;
			this.biquad.set(
				designBiquad({ type: this.type, frequency, gainDb, q: this.q, sampleRate: this.sampleRate }),
			);
		}
		this.biquad.process(block.left, block.right, start, end);
	}
}

export class ClipProcessor {
	private readonly robot: RobotVoice | null;
	private readonly gate: NoiseGate | null;
	private readonly deEsser: DeEsser | null;
	private readonly compressor: Compressor | null;
	private readonly reverb: Reverb | null;
	private readonly echo: Echo | null;
	private readonly lowCut: Filter[];
	private readonly highCut: Filter[];
	private readonly low: Filter | null;
	private readonly mid: Filter | null;
	private readonly high: Filter | null;
	private readonly hasDrive: boolean;
	private readonly hasPan: boolean;
	private readonly latency: number;

	constructor(
		private readonly sound: ClipSound,
		private readonly sampleRate: number,
	) {
		const { peak } = sound;
		const cuts = (type: BiquadType) => CUT_Q.map((q) => new Filter(type, sampleRate, q));
		this.robot = peak.robot > 0 ? new RobotVoice({ sampleRate, amount: peak.robot }) : null;
		this.latency = latencyFrames(peak, sampleRate);
		this.gate = peak.gate ? new NoiseGate(sampleRate) : null;
		this.deEsser = peak.deEsser > 0 ? new DeEsser(sampleRate) : null;
		this.compressor = peak.compressor ? new Compressor(sampleRate) : null;
		this.reverb = peak.reverb.mix > 0 ? new Reverb({ sampleRate, ...peak.reverb }) : null;
		this.echo = peak.delay.mix > 0 ? new Echo({ sampleRate, ...peak.delay }) : null;
		this.lowCut = peak.lowCut !== null ? cuts("highpass") : [];
		this.highCut = peak.highCut !== null ? cuts("lowpass") : [];
		this.low = peak.eqLow !== 0 ? new Filter("lowshelf", sampleRate) : null;
		this.mid = peak.eqMid !== 0 ? new Filter("peaking", sampleRate, EQ_MID_Q) : null;
		this.high = peak.eqHigh !== 0 ? new Filter("highshelf", sampleRate) : null;
		this.hasDrive = peak.drive > 0;
		this.hasPan = peak.pan !== 0;
	}

	/** Processes `length` frames in place. `frame` counts from the start of the clip. */
	process(block: StereoBlock, frame: number, length: number): void {
		let at = 0;
		// A sound that never changes is read once; a block boundary would add nothing.
		const constant = this.sound.isStatic ? this.sound.peak : null;
		while (at < length) {
			const from = frame + at - this.latency;
			const untilGrid = BLOCK - (((from % BLOCK) + BLOCK) % BLOCK);
			const end = Math.min(length, at + untilGrid);
			const time = from / this.sampleRate;
			const nextTime = (frame + end - this.latency) / this.sampleRate;
			const fx = constant ?? this.sound.fxAt(time);
			const nextFx = constant ?? this.sound.fxAt(nextTime);
			this.processBlock({ block, start: at, end, fx, nextFx, time, nextTime });
			at = end;
		}
	}

	private processBlock({
		block,
		start,
		end,
		fx,
		nextFx,
		time,
		nextTime,
	}: {
		block: StereoBlock;
		start: number;
		end: number;
		fx: AudioFxSettings;
		nextFx: AudioFxSettings;
		time: number;
		nextTime: number;
	}): void {
		const { left, right } = block;
		this.robot?.process(left, right, start, end);
		if (this.gate && fx.gate) {
			this.gate.set({ ...fx.gate, releaseMs: 150 });
			this.gate.process(left, right, start, end);
		}
		for (const filter of this.lowCut) filter.run(block, start, end, Math.max(10, fx.lowCut ?? 10));
		this.low?.run(block, start, end, EQ_LOW_HZ, fx.eqLow);
		this.mid?.run(block, start, end, fx.eqMidFrequency, fx.eqMid);
		this.high?.run(block, start, end, EQ_HIGH_HZ, fx.eqHigh);
		if (this.compressor && fx.compressor) {
			this.compressor.set(fx.compressor);
			this.compressor.process(left, right, start, end);
		}
		if (this.deEsser) {
			this.deEsser.set(fx.deEsser);
			this.deEsser.process(left, right, start, end);
		}
		if (this.hasDrive && fx.drive > 0) applyDrive({ left, right, start, end, amount: fx.drive });
		for (const filter of this.highCut) filter.run(block, start, end, fx.highCut ?? 20_000);

		this.applyGain(block, start, end, this.sound.gainAt(time), this.sound.gainAt(nextTime));

		const ramp = (from: number, to: number) => {
			const step = (to - from) / (end - start);
			return (index: number) => from + step * (index - start);
		};
		this.echo?.process({ left, right, start, end, mixAt: ramp(fx.delay.mix, nextFx.delay.mix) });
		this.reverb?.process({ left, right, start, end, mixAt: ramp(fx.reverb.mix, nextFx.reverb.mix) });
		if (this.hasPan) this.applyPan(block, start, end, panMatrix(fx.pan), panMatrix(nextFx.pan));
	}

	private applyGain(block: StereoBlock, start: number, end: number, from: number, to: number): void {
		if (from === 1 && to === 1) return;
		const { left, right } = block;
		const step = (to - from) / (end - start);
		let gain = from;
		for (let i = start; i < end; i++) {
			left[i] *= gain;
			right[i] *= gain;
			gain += step;
		}
	}

	private applyPan(block: StereoBlock, start: number, end: number, from: PanMatrix, to: PanMatrix): void {
		const { left, right } = block;
		const step = 1 / (end - start);
		let { leftToLeft, rightToLeft, leftToRight, rightToRight } = from;
		const leftToLeftStep = (to.leftToLeft - leftToLeft) * step;
		const rightToLeftStep = (to.rightToLeft - rightToLeft) * step;
		const leftToRightStep = (to.leftToRight - leftToRight) * step;
		const rightToRightStep = (to.rightToRight - rightToRight) * step;
		for (let i = start; i < end; i++) {
			const l = left[i];
			const r = right[i];
			left[i] = l * leftToLeft + r * rightToLeft;
			right[i] = l * leftToRight + r * rightToRight;
			leftToLeft += leftToLeftStep;
			rightToLeft += rightToLeftStep;
			leftToRight += leftToRightStep;
			rightToRight += rightToRightStep;
		}
	}
}
