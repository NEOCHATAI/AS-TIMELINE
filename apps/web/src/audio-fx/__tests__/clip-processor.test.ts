import { describe, expect, test } from "bun:test";
import { ClipProcessor, tailSeconds } from "../clip-processor";
import { compressorCurve } from "../dsp/dynamics";
import { fadeGain, panMatrix } from "../dsp/levels";
import { db, largestStep, noise, rms, sine, staticSound, toneLevel } from "./signals";
import type { ParamValues } from "@/params";

const RATE = 48_000;

function run(params: ParamValues, left: Float32Array, right = left, pieces = [left.length]) {
	const processor = new ClipProcessor(staticSound(params), RATE);
	const out = { left: Float32Array.from(left), right: Float32Array.from(right) };
	let at = 0;
	for (let piece = 0; at < left.length; piece++) {
		const length = Math.min(pieces[piece % pieces.length], left.length - at);
		processor.process(
			{ left: out.left.subarray(at, at + length), right: out.right.subarray(at, at + length) },
			at,
			length,
		);
		at += length;
	}
	return out;
}

/** Change in level of a tone, in dB, once the filters have settled. */
function response(params: ParamValues, frequency: number) {
	const input = sine({ frequency, seconds: 0.5, sampleRate: RATE, gain: 0.25 });
	const { left } = run(params, input);
	const measure = (samples: Float32Array) =>
		toneLevel({ samples, frequency, sampleRate: RATE, from: RATE / 4 });
	return db(measure(left) / measure(input));
}

describe("clip processor", () => {
	test("default settings leave every sample exactly as it was", () => {
		const left = noise({ length: 20_000, gain: 0.9 });
		const right = noise({ length: 20_000, gain: 0.9, seed: 9 });
		const out = run({}, left, right, [1000, 77]);
		expect(out.left).toEqual(left);
		expect(out.right).toEqual(right);
	});

	test("the EQ bands move the frequencies they say", () => {
		expect(response({ "audio.eq.low": 9 }, 40)).toBeCloseTo(9, 0);
		expect(Math.abs(response({ "audio.eq.low": 9 }, 3000))).toBeLessThan(0.2);
		expect(response({ "audio.eq.mid": -12, "audio.eq.midFrequency": 1500 }, 1500)).toBeCloseTo(-12, 1);
		expect(Math.abs(response({ "audio.eq.mid": -12, "audio.eq.midFrequency": 1500 }, 80))).toBeLessThan(0.3);
		expect(response({ "audio.eq.high": 6 }, 18_000)).toBeCloseTo(6, 0);
	});

	test("cuts are 3 dB down at the corner and fall 24 dB per octave", () => {
		expect(response({ "audio.lowCut": 200 }, 200)).toBeCloseTo(-3, 0);
		expect(response({ "audio.lowCut": 200 }, 100)).toBeCloseTo(-24, 0);
		expect(Math.abs(response({ "audio.lowCut": 200 }, 2000))).toBeLessThan(0.1);
		expect(response({ "audio.highCut": 3000 }, 3000)).toBeCloseTo(-3, 0);
		expect(response({ "audio.highCut": 3000 }, 6000)).toBeLessThan(-23);
	});

	test("the compressor settles on its curve and leaves quiet sound alone", () => {
		const params = {
			"audio.compressor.enabled": true,
			"audio.compressor.threshold": -20,
			"audio.compressor.ratio": 4,
		};
		const level = (inputDb: number) => {
			const input = sine({ frequency: 1000, seconds: 1, sampleRate: RATE, gain: 10 ** (inputDb / 20) });
			const { left } = run(params, input);
			return db(rms(left, RATE / 2) * Math.SQRT2);
		};
		expect(level(-40)).toBeCloseTo(-40, 1);
		// A peak detector with release sits a little under the static curve on a sine.
		expect(Math.abs(level(-4) - compressorCurve({ inputDb: -4, thresholdDb: -20, ratio: 4 }))).toBeLessThan(1.2);
		expect(compressorCurve({ inputDb: 0, thresholdDb: -20, ratio: 4 })).toBeCloseTo(-15, 5);
	});

	test("the gate closes on room noise and opens for the voice", () => {
		const input = new Float32Array(RATE * 2);
		input.set(noise({ length: RATE * 2, gain: 0.002 }));
		const voice = sine({ frequency: 220, seconds: 0.5, sampleRate: RATE, gain: 0.3 });
		for (let i = 0; i < voice.length; i++) input[RATE + i] += voice[i];
		const { left } = run({ "audio.gate.enabled": true, "audio.gate.threshold": -40 }, input);
		expect(db(rms(left, RATE / 2, RATE) / rms(input, RATE / 2, RATE))).toBeLessThan(-35);
		expect(db(rms(left, RATE * 1.1, RATE * 1.4) / rms(input, RATE * 1.1, RATE * 1.4))).toBeCloseTo(0, 1);
	});

	test("the de-esser turns down an s, not a vowel", () => {
		const params = { "audio.deEsser": 80 };
		expect(response(params, 8000)).toBeLessThan(-6);
		expect(Math.abs(response(params, 500))).toBeLessThan(0.1);
	});

	test("pan keeps the power of a centred voice and moves it fully aside", () => {
		for (const pan of [-1, -0.5, -0.2, 0, 0.3, 0.7, 1]) {
			const m = panMatrix(pan);
			const l = m.leftToLeft + m.rightToLeft;
			const r = m.leftToRight + m.rightToRight;
			expect(Math.abs(10 * Math.log10((l * l + r * r) / 2))).toBeLessThan(0.6);
		}
		const input = sine({ frequency: 440, seconds: 0.2, sampleRate: RATE, gain: 0.5 });
		const right = run({ "audio.pan": 100 }, input);
		expect(rms(right.left)).toBe(0);
		expect(db(rms(right.right) / rms(input))).toBeCloseTo(3.01, 1);
	});

	test("two smooth fades crossing keep the same power all the way", () => {
		for (let step = 0; step <= 20; step++) {
			const x = step / 20;
			const power =
				fadeGain({ progress: x, curve: "smooth" }) ** 2 +
				fadeGain({ progress: 1 - x, curve: "smooth" }) ** 2;
			expect(power).toBeCloseTo(1, 10);
		}
	});

	test("reverb and echo ring on after the sound and die away in their tail", () => {
		const params = { "audio.reverb.mix": 50, "audio.reverb.size": 30, "audio.delay.mix": 40, "audio.delay.time": 200 };
		const tail = tailSeconds(staticSound(params).peak);
		const input = new Float32Array(Math.ceil(RATE * (0.3 + tail)));
		input.set(noise({ length: RATE * 0.3, gain: 0.5 }));
		const { left, right } = run(params, input);
		const at = Math.round(RATE * 0.35);
		expect(rms(left, at, at + 4800)).toBeGreaterThan(0.005);
		expect(rms(left, left.length - 4800)).toBeLessThan(0.002);
		// The room is stereo even for a mono voice.
		expect(rms(left.map((value, i) => value - right[i]), at, at + 4800)).toBeGreaterThan(0.001);
	});

	test("reverb loudness stays close to the dry sound at any size", () => {
		const input = noise({ length: RATE * 3, gain: 0.3 });
		for (const size of [0, 40, 80, 100]) {
			const { left } = run({ "audio.reverb.mix": 100, "audio.reverb.size": size }, input);
			expect(Math.abs(db(rms(left, RATE * 2) / rms(input)))).toBeLessThan(6);
		}
	});

	test("the robot voice keeps one pitch whatever goes in, at a similar level", () => {
		const input = new Float32Array(RATE);
		for (let i = 0; i < RATE; i++) {
			const t = i / RATE;
			input[i] = 0.4 * Math.sin(2 * Math.PI * (200 * t + 60 * t * t));
		}
		const { left } = run({ "audio.robot": 100 }, input);
		const at = (lag: number) => {
			let sum = 0;
			for (let i = RATE / 4; i < RATE / 2; i++) sum += left[i] * left[i + lag];
			return sum;
		};
		const period = Math.round(RATE / 108);
		expect(at(period) / at(0)).toBeGreaterThan(0.8);
		expect(Math.abs(db(rms(left, RATE / 4) / rms(input)))).toBeLessThan(8);
	});

	test("cutting the work into odd pieces changes nothing", () => {
		const input = noise({ length: 30_000, gain: 0.4 });
		const params = {
			"audio.eq.low": 6,
			"audio.lowCut": 90,
			"audio.compressor.enabled": true,
			"audio.reverb.mix": 30,
			"audio.delay.mix": 20,
			"audio.robot": 50,
			"audio.pan": -30,
		};
		const whole = run(params, input);
		const pieces = run(params, input, input, [1, 63, 500, 4096, 7]);
		let largest = 0;
		for (let i = 0; i < input.length; i++) largest = Math.max(largest, Math.abs(whole.left[i] - pieces.left[i]));
		expect(largest).toBeLessThan(1e-5);
	});

	test("a moving gain has no steps in it", () => {
		const processor = new ClipProcessor(staticSound({}, (time) => Math.min(1, time * 2)), RATE);
		const input = new Float32Array(RATE).fill(0.8);
		processor.process({ left: input, right: Float32Array.from(input) }, 0, RATE);
		expect(largestStep(input)).toBeLessThan(0.0001);
		expect(input[RATE / 4]).toBeCloseTo(0.4, 3);
	});
});
