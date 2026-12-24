import { designBiquad, StereoBiquad } from "./biquad";
import { dbToGain } from "./levels";

/** One-pole smoothing factor that covers 63% of a change in `seconds`. */
function smoothing(seconds: number, sampleRate: number): number {
	return seconds <= 0 ? 0 : Math.exp(-1 / (seconds * sampleRate));
}

const TINY = 1e-9;
const DB_PER_LOG = 20 / Math.LN10;

export interface CompressorSettings {
	thresholdDb: number;
	ratio: number;
	attackMs: number;
	releaseMs: number;
	makeupDb: number;
}

/** Output level for an input level, with a soft knee. */
export function compressorCurve({
	inputDb,
	thresholdDb,
	ratio,
	kneeDb = 6,
}: {
	inputDb: number;
	thresholdDb: number;
	ratio: number;
	kneeDb?: number;
}): number {
	const over = inputDb - thresholdDb;
	if (over <= -kneeDb / 2) return inputDb;
	const slope = 1 / Math.max(1, ratio) - 1;
	if (over >= kneeDb / 2) return inputDb + slope * over;
	return inputDb + (slope * (over + kneeDb / 2) ** 2) / (2 * kneeDb);
}

/** Stereo-linked, so a loud side never pulls the image across. */
export class Compressor {
	private reductionDb = 0;
	private settings: CompressorSettings = {
		thresholdDb: 0,
		ratio: 1,
		attackMs: 10,
		releaseMs: 120,
		makeupDb: 0,
	};

	constructor(private readonly sampleRate: number) {}

	set(settings: CompressorSettings): void {
		this.settings = settings;
	}

	process(left: Float32Array, right: Float32Array, start: number, end: number): void {
		const { thresholdDb, ratio, attackMs, releaseMs, makeupDb } = this.settings;
		const attack = smoothing(attackMs / 1000, this.sampleRate);
		const release = smoothing(releaseMs / 1000, this.sampleRate);
		let reduction = this.reductionDb;
		for (let i = start; i < end; i++) {
			const peak = Math.max(Math.abs(left[i]), Math.abs(right[i]));
			const inputDb = DB_PER_LOG * Math.log(peak + TINY);
			const wanted = inputDb - compressorCurve({ inputDb, thresholdDb, ratio });
			const factor = wanted > reduction ? attack : release;
			reduction = wanted + (reduction - wanted) * factor;
			const gain = Math.exp((makeupDb - reduction) / DB_PER_LOG);
			left[i] *= gain;
			right[i] *= gain;
		}
		this.reductionDb = reduction;
	}
}

export interface GateSettings {
	thresholdDb: number;
	/** How far closed the gate goes, in dB below normal. */
	reductionDb: number;
	releaseMs: number;
}

const GATE_HOLD_SECONDS = 0.06;
const GATE_ATTACK_SECONDS = 0.002;
/** Closes a little below where it opens, so it doesn't chatter. */
const GATE_HYSTERESIS_DB = 4;

export class NoiseGate {
	private gain = 0;
	private envelope = 0;
	private hold = 0;
	private open = false;
	private settings: GateSettings = { thresholdDb: -60, reductionDb: 40, releaseMs: 150 };

	constructor(private readonly sampleRate: number) {}

	set(settings: GateSettings): void {
		this.settings = settings;
	}

	process(left: Float32Array, right: Float32Array, start: number, end: number): void {
		const { thresholdDb, reductionDb, releaseMs } = this.settings;
		const openAt = dbToGain(thresholdDb);
		const closeAt = dbToGain(thresholdDb - GATE_HYSTERESIS_DB);
		const closed = dbToGain(-Math.abs(reductionDb));
		const attack = smoothing(GATE_ATTACK_SECONDS, this.sampleRate);
		const release = smoothing(releaseMs / 1000, this.sampleRate);
		const fall = smoothing(0.015, this.sampleRate);
		const holdFrames = Math.round(GATE_HOLD_SECONDS * this.sampleRate);
		for (let i = start; i < end; i++) {
			const peak = Math.max(Math.abs(left[i]), Math.abs(right[i]));
			this.envelope = peak > this.envelope ? peak : peak + (this.envelope - peak) * fall;
			if (this.envelope >= openAt) {
				this.open = true;
				this.hold = holdFrames;
			} else if (this.envelope < closeAt && this.hold > 0) {
				this.hold--;
			} else if (this.envelope < closeAt) {
				this.open = false;
			}
			const target = this.open ? 1 : closed;
			this.gain = target + (this.gain - target) * (target > this.gain ? attack : release);
			left[i] *= this.gain;
			right[i] *= this.gain;
		}
	}
}

const SIBILANCE_HZ = 5500;
const MAX_DE_ESS_DB = 14;

/** Turns down the "s" band only while it dominates the voice. */
export class DeEsser {
	// Two equal stages each way (Linkwitz-Riley), so the bands add back up evenly.
	private readonly highStages = [new StereoBiquad(), new StereoBiquad()];
	private readonly lowStages = [new StereoBiquad(), new StereoBiquad()];
	private bandEnvelope = 0;
	private fullEnvelope = 0;
	private gain = 1;
	private amount = 0;
	private highLeft = new Float32Array(0);
	private highRight = new Float32Array(0);

	constructor(private readonly sampleRate: number) {
		for (const stage of this.highStages) {
			stage.set(designBiquad({ type: "highpass", frequency: SIBILANCE_HZ, sampleRate }));
		}
		for (const stage of this.lowStages) {
			stage.set(designBiquad({ type: "lowpass", frequency: SIBILANCE_HZ, sampleRate }));
		}
	}

	/** 0 to 1. */
	set(amount: number): void {
		this.amount = amount;
	}

	process(left: Float32Array, right: Float32Array, start: number, end: number): void {
		const length = end - start;
		if (this.highLeft.length < length) {
			this.highLeft = new Float32Array(length);
			this.highRight = new Float32Array(length);
		}
		const { highLeft, highRight, sampleRate } = this;
		highLeft.set(left.subarray(start, end));
		highRight.set(right.subarray(start, end));
		for (const stage of this.highStages) stage.process(highLeft, highRight, 0, length);
		for (const stage of this.lowStages) stage.process(left, right, start, end);

		const follow = smoothing(0.004, sampleRate);
		const attack = smoothing(0.001, sampleRate);
		const release = smoothing(0.05, sampleRate);
		// More amount also means reacting to milder sibilance.
		const allowed = 0.55 - 0.35 * this.amount;
		const floor = dbToGain(-MAX_DE_ESS_DB * this.amount);
		for (let i = 0; i < length; i++) {
			const at = start + i;
			const band = highLeft[i] ** 2 + highRight[i] ** 2;
			const full = band + left[at] ** 2 + right[at] ** 2;
			this.bandEnvelope = band + (this.bandEnvelope - band) * follow;
			this.fullEnvelope = full + (this.fullEnvelope - full) * follow;
			const share = Math.sqrt(this.bandEnvelope / (this.fullEnvelope + TINY));
			const isAudible = this.bandEnvelope > 1e-6;
			const target = isAudible && share > allowed ? Math.max(floor, allowed / share) : 1;
			this.gain = target + (this.gain - target) * (target < this.gain ? attack : release);
			left[at] += this.gain * highLeft[i];
			right[at] += this.gain * highRight[i];
		}
	}
}

/** Soft saturation for radio, phone and megaphone sounds. 0 to 1. */
export function applyDrive({
	left,
	right,
	start,
	end,
	amount,
}: {
	left: Float32Array;
	right: Float32Array;
	start: number;
	end: number;
	amount: number;
}): void {
	const push = 1 + amount * 14;
	const level = 1 / Math.tanh(push * 0.5) / 2;
	for (let i = start; i < end; i++) {
		left[i] += (Math.tanh(left[i] * push) * level - left[i]) * amount;
		right[i] += (Math.tanh(right[i] * push) * level - right[i]) * amount;
	}
}
