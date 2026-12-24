import { describe, expect, test } from "bun:test";
import { db, noise, sine } from "@/audio-fx/__tests__/signals";
import { detectBeats, findOnsets, onsetStrength } from "../beats";
import { LoudnessMeter, measureLoudness } from "../loudness";
import { findSilences, invertRanges, mergeRanges } from "../silence";
import { measureBands } from "../spectrum";
import { speechLikeness } from "../speech";
import { encodeWav } from "../wav";
import { buildWaveform } from "../waveform";
import { describeSignal } from "../describe";
import { computeSpectrogram, formatClock, frequencyToRow, labelStep } from "../spectrogram";

const RATE = 48_000;
const stereo = (samples: Float32Array, sampleRate = RATE) => ({ channels: [samples, samples], sampleRate });

describe("loudness", () => {
	test("the standard's calibration tone reads as its own level", () => {
		for (const sampleRate of [48_000, 44_100]) {
			for (const level of [-23, -33]) {
				const tone = sine({ frequency: 997, seconds: 10, sampleRate, gain: 10 ** (level / 20) });
				const report = measureLoudness(stereo(tone, sampleRate));
				expect(Math.abs((report.integrated ?? 0) - level)).toBeLessThan(0.1);
				expect(report.truePeak).toBeCloseTo(level, 1);
				expect(report.shortTerm[50]).toBeCloseTo(level, 1);
			}
		}
	});

	test("a tone in one channel only is 3 dB quieter", () => {
		const tone = sine({ frequency: 997, seconds: 5, sampleRate: RATE, gain: 0.1 });
		const { integrated } = measureLoudness({ channels: [tone, new Float32Array(tone.length)], sampleRate: RATE });
		expect(Math.abs((integrated ?? 0) - -23.01)).toBeLessThan(0.1);
	});

	test("long pauses and quiet passages don't drag the reading down (EBU 3341 case 3)", () => {
		const part = (level: number, seconds: number) =>
			Array.from(sine({ frequency: 1000, seconds, sampleRate: RATE, gain: 10 ** (level / 20) }));
		const samples = Float32Array.from([...part(-36, 10), ...part(-23, 60), ...part(-36, 10)]);
		expect(Math.abs((measureLoudness(stereo(samples)).integrated ?? 0) - -23)).toBeLessThan(0.1);
		const range = measureLoudness(stereo(Float32Array.from([...part(-20, 20), ...part(-30, 20)]))).range;
		expect(Math.abs(range - 10)).toBeLessThan(1);
	});

	test("true peak sees the peak between samples", () => {
		// A quarter-rate tone sampled 45 degrees off its peaks.
		const samples = Float32Array.from({ length: RATE }, (_, i) => Math.sin((Math.PI / 2) * i + Math.PI / 4));
		const report = measureLoudness(stereo(samples));
		expect(report.samplePeak).toBeCloseTo(-3.01, 1);
		expect(Math.abs(report.truePeak)).toBeLessThan(0.3);
	});

	test("silence has no loudness", () => {
		const report = measureLoudness(stereo(new Float32Array(RATE)));
		expect(report.integrated).toBeNull();
		expect(report.truePeak).toBe(-120);
	});
});

/** Bursts of noise-coloured "speech" with a hissing room underneath. */
function talk(ranges: Array<[number, number]>, seconds: number) {
	const samples = noise({ length: RATE * seconds, gain: 0.002 });
	for (const [start, end] of ranges) {
		const voice = sine({ frequency: 180, seconds: end - start, sampleRate: RATE, gain: 0.3 });
		const from = Math.round(start * RATE);
		for (let i = 0; i < voice.length; i++) samples[from + i] += voice[i];
	}
	return samples;
}

describe("silence", () => {
	test("finds the pauses, less their padding, over room noise", () => {
		const samples = talk([[0.8, 2], [2.2, 4], [5.5, 7]], 8);
		const ranges = findSilences(stereo(samples), { minSeconds: 0.5, paddingSeconds: 0.1 });
		// The 0.2 s breath at 2 s is too short to count.
		const expected = [[0, 0.7], [4.1, 5.4], [7.1, 8]];
		expect(ranges.length).toBe(3);
		ranges.forEach(({ start, end }, index) => {
			expect(Math.abs(start - expected[index][0])).toBeLessThan(0.02);
			expect(Math.abs(end - expected[index][1])).toBeLessThan(0.02);
		});
	});

	test("a steady sound has no pauses, and silence is one", () => {
		expect(findSilences(stereo(sine({ frequency: 300, seconds: 3, sampleRate: RATE, gain: 0.01 })))).toEqual([]);
		expect(findSilences(stereo(new Float32Array(RATE * 2)))).toEqual([{ start: 0, end: 2 }]);
	});

	test("ranges invert and merge", () => {
		const ranges = [{ start: 0, end: 1 }, { start: 2, end: 3 }];
		expect(invertRanges(ranges, 4)).toEqual([{ start: 1, end: 2 }, { start: 3, end: 4 }]);
		expect(mergeRanges(ranges, 1)).toEqual([{ start: 0, end: 3 }]);
		expect(mergeRanges(ranges, 0.5)).toEqual(ranges);
	});
});

function clicks({ bpm, seconds, offset = 0.25, hum = 0 }: { bpm: number; seconds: number; offset?: number; hum?: number }) {
	const samples = sine({ frequency: 110, seconds, sampleRate: RATE, gain: hum });
	const click = sine({ frequency: 1500, seconds: 0.02, sampleRate: RATE, gain: 0.7 });
	const times: number[] = [];
	for (let time = offset; time < seconds - 0.05; time += 60 / bpm) {
		times.push(time);
		const from = Math.round(time * RATE);
		for (let i = 0; i < click.length; i++) samples[from + i] += click[i] * (1 - i / click.length);
	}
	return { samples, times };
}

describe("beats", () => {
	for (const bpm of [72, 93.5, 120, 128, 174]) {
		test(`a ${bpm} BPM click track gives that tempo and every beat`, () => {
			const { samples, times } = clicks({ bpm, seconds: 20, hum: 0.05 });
			const grid = detectBeats(stereo(samples));
			expect(Math.abs((grid.bpm ?? 0) - bpm)).toBeLessThan(0.3);
			expect(grid.confidence).toBeGreaterThan(0.5);
			expect(Math.abs(grid.beats.length - times.length)).toBeLessThanOrEqual(1);
			for (const beat of grid.beats) {
				const nearest = Math.min(...times.map((time) => Math.abs(time - beat)));
				expect(nearest).toBeLessThan(0.012);
			}
		});
	}

	test("noise and silence have no beat", () => {
		expect(detectBeats(stereo(noise({ length: RATE * 12, gain: 0.3 }))).bpm).toBeNull();
		expect(detectBeats(stereo(new Float32Array(RATE * 12))).bpm).toBeNull();
	});

	test("onsets land on the hits", () => {
		const { samples, times } = clicks({ bpm: 90, seconds: 6 });
		const onsets = findOnsets(onsetStrength(stereo(samples)));
		expect(onsets.length).toBe(times.length);
		onsets.forEach((time, index) => expect(Math.abs(time - times[index])).toBeLessThan(0.012));
	});
});

describe("content", () => {
	test("bands name where the energy is", () => {
		const [top] = measureBands(stereo(sine({ frequency: 1000, seconds: 2, sampleRate: RATE, gain: 0.3 })));
		expect(top.band).toBe("mid");
		expect(top.share).toBeGreaterThan(99);
		expect(measureBands(stereo(sine({ frequency: 100, seconds: 2, sampleRate: RATE, gain: 0.3 })))[0].band).toBe("bass");
	});

	test("syllables read as speech; tones, noise and silence don't", () => {
		const speech = new Float32Array(RATE * 6);
		let phase = 0;
		for (let i = 0; i < speech.length; i++) {
			const t = i / RATE;
			const pitch = 130 + 25 * Math.sin(2 * Math.PI * 0.7 * t);
			phase += (2 * Math.PI * pitch) / RATE;
			const syllable = Math.max(0, Math.sin(2 * Math.PI * 2.1 * t + Math.sin(3 * t))) ** 1.5;
			for (let harmonic = 1; harmonic <= 14; harmonic++) speech[i] += (Math.sin(phase * harmonic) / harmonic) * 0.25 * syllable;
		}
		const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
		const score = (samples: Float32Array) => mean(speechLikeness(stereo(samples)));
		expect(score(speech)).toBeGreaterThan(0.6);
		expect(score(sine({ frequency: 440, seconds: 6, sampleRate: RATE, gain: 0.3 }))).toBeLessThan(0.2);
		expect(score(noise({ length: RATE * 6, gain: 0.3 }))).toBeLessThan(0.3);
		expect(score(new Float32Array(RATE * 6))).toBe(0);
	});

	test("waveform points hold the extremes of their slice", () => {
		const samples = new Float32Array(1000);
		samples[250] = 0.9;
		samples[760] = -0.5;
		const data = buildWaveform({ signal: { channels: [samples], sampleRate: 1000 }, points: 10 });
		expect(data.max[2]).toBeCloseTo(0.9, 5);
		expect(data.min[7]).toBeCloseTo(-0.5, 5);
		expect(data.rms[0]).toBe(0);
		expect(data.secondsPerPoint).toBeCloseTo(0.1, 8);
	});

	test("WAV files are well formed and keep the samples", () => {
		const left = sine({ frequency: 500, seconds: 0.1, sampleRate: 16_000, gain: 0.5 });
		const wav = encodeWav({ channels: [left, left.map((value) => -value)], sampleRate: 16_000 });
		const view = new DataView(wav.buffer);
		expect(new TextDecoder().decode(wav.subarray(0, 4))).toBe("RIFF");
		expect(view.getUint32(24, true)).toBe(16_000);
		expect(view.getUint16(22, true)).toBe(2);
		expect(view.getUint32(40, true)).toBe(left.length * 4);
		expect(view.getInt16(44 + 40 * 4, true) / 32_767).toBeCloseTo(left[40], 3);
		expect(view.getInt16(46 + 40 * 4, true) / 32_767).toBeCloseTo(-left[40], 3);
	});

	test("the level helpers agree with each other", () => {
		expect(db(0.5)).toBeCloseTo(-6.02, 2);
	});
});

describe("description and spectrogram", () => {
	test("a description uses timeline times and stays small", () => {
		const { samples } = clicks({ bpm: 120, seconds: 30, hum: 0 });
		const description = describeSignal({ signal: stereo(samples), offset: 10 });
		expect(description.start).toBe(10);
		expect(description.end).toBe(40);
		expect(description.tempo.bpm).toBeCloseTo(120, 0);
		expect(description.beats[0]).toBeCloseTo(10.25, 1);
		expect(description.silences.every(({ start, end }) => start >= 10 && end <= 40)).toBe(true);
		expect(JSON.stringify(description).length).toBeLessThan(6000);
		expect(describeSignal({ signal: stereo(new Float32Array(RATE)) }).loudness.integrated).toBeNull();
	});

	test("a tone draws one bright line at its frequency", () => {
		const data = computeSpectrogram({
			signal: stereo(sine({ frequency: 1000, seconds: 2, sampleRate: RATE, gain: 0.5 })),
			width: 50,
			height: 200,
		});
		const column = Array.from({ length: 200 }, (_, row) => data.levels[row * 50 + 25]);
		const brightest = column.indexOf(Math.max(...column));
		const expected = frequencyToRow({ frequency: 1000, height: 200, ...data });
		expect(Math.abs(brightest - expected)).toBeLessThan(2);
		expect(column[20]).toBeLessThan(20);
	});

	test("axis labels", () => {
		expect(labelStep(30, 10)).toBe(5);
		expect(formatClock(65)).toBe("1:05");
		expect(formatClock(1.5, 0.5)).toBe("0:01.5");
	});
});

describe("loudness of sound that arrives in pieces", () => {
	test("reads the same as in one piece", () => {
		const sampleRate = 48_000;
		const left = noise({ length: sampleRate * 4, gain: 0.3, seed: 4 });
		const right = sine({ frequency: 440, seconds: 4, sampleRate, gain: 0.5 });
		const whole = measureLoudness({ channels: [left, right], sampleRate });
		const meter = new LoudnessMeter({ sampleRate, channels: 2 });
		for (let from = 0; from < left.length; from += 7777) {
			meter.push([left.subarray(from, from + 7777), right.subarray(from, from + 7777)]);
		}
		const pieces = meter.report();
		expect(pieces.integrated).toBeCloseTo(whole.integrated ?? 0, 6);
		expect(pieces.truePeak).toBeCloseTo(whole.truePeak, 3);
		expect(pieces.shortTerm.length).toBe(whole.shortTerm.length);
	});
});
