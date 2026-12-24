import { describe, expect, test } from "bun:test";
import { findOffset } from "../sync-sound";
import { gaussian, random } from "./scenes";

const RATE = 16_000;

/** Bursts of voice-like tones and hiss at irregular moments. */
function event({ seconds, seed }: { seconds: number; seed: number }): Float32Array {
	const next = random(seed);
	const out = new Float32Array(seconds * RATE);
	for (let at = 0.1; at < seconds - 0.5; ) {
		const length = 0.05 + 0.3 * next();
		const pitch = 120 + 300 * next();
		const level = 0.2 + 0.8 * next();
		const hiss = next();
		const from = Math.round(at * RATE);
		const count = Math.round(length * RATE);
		for (let i = 0; i < count; i++) {
			const envelope = Math.min(1, i / (0.005 * RATE)) * Math.exp((-3 * i) / count);
			let tone = 0;
			for (let harmonic = 1; harmonic < 8; harmonic++) {
				tone += Math.sin((2 * Math.PI * pitch * harmonic * i) / RATE) / harmonic;
			}
			out[from + i] += 0.3 * level * envelope * (hiss * gaussian(next) + (1 - hiss) * tone);
		}
		at += length + 0.02 + 0.75 * next() ** 2;
	}
	return out;
}

/** What one camera's microphone makes of it. `start` need not fall on a sample. */
function recording({
	sound,
	start,
	seconds,
	gain,
	noise,
	seed,
	hasEcho = false,
}: {
	sound: Float32Array;
	start: number;
	seconds: number;
	gain: number;
	noise: number;
	seed: number;
	hasEcho?: boolean;
}): Float32Array {
	const next = random(seed);
	const at = (index: number) => sound[index] ?? 0;
	return Float32Array.from({ length: seconds * RATE }, (_, i) => {
		const place = start * RATE + i;
		const left = Math.floor(place);
		let value = at(left) * (1 - place + left) + at(left + 1) * (place - left);
		if (hasEcho) value = 0.7 * value + 0.35 * at(left - 180) + 0.25 * at(left - 370);
		return gain * (value + noise * gaussian(next));
	});
}

const sound = event({ seconds: 90, seed: 3 });
const loudness = Math.sqrt(sound.reduce((sum, value) => sum + value * value, 0) / sound.length);

function compare({ startA, startB, noise, hasEcho }: { startA: number; startB: number; noise: number; hasEcho?: boolean }) {
	const a = recording({ sound, start: startA, seconds: 40, gain: 1, noise: noise * loudness, seed: 1 });
	const b = recording({ sound, start: startB, seconds: 30, gain: 0.2, noise: noise * loudness, seed: 2, hasEcho });
	const { offset, confidence } = findOffset({ a, b, sampleRate: RATE });
	return { milliseconds: Math.abs(offset - (startB - startA)) * 1000, confidence };
}

describe("lining up two recordings", () => {
	test("noise as loud as the event, and another level", () => {
		const { milliseconds, confidence } = compare({ startA: 10, startB: 17.33331, noise: 1 });
		expect(milliseconds).toBeLessThan(0.1);
		expect(confidence).toBeGreaterThan(0.8);
	}, 30_000);

	test("the second camera started first, in a room with echo", () => {
		const { milliseconds, confidence } = compare({ startA: 30, startB: 22.12345, noise: 0.3, hasEcho: true });
		expect(milliseconds).toBeLessThan(0.1);
		expect(confidence).toBeGreaterThan(0.8);
	}, 30_000);

	test("only five seconds in common", () => {
		const { milliseconds, confidence } = compare({ startA: 10, startB: 45, noise: 0.1 });
		expect(milliseconds).toBeLessThan(0.1);
		expect(confidence).toBeGreaterThan(0.6);
	}, 30_000);

	test("different events don't match", () => {
		for (const seed of [50, 51, 52]) {
			const a = event({ seconds: 40, seed });
			const b = event({ seconds: 30, seed: seed + 40 });
			expect(findOffset({ a, b, sampleRate: RATE }).confidence).toBeLessThan(0.4);
		}
	}, 30_000);

	test("silence and empty recordings give no confidence", () => {
		const silence = new Float32Array(RATE * 5);
		expect(findOffset({ a: silence, b: silence, sampleRate: RATE }).confidence).toBe(0);
		expect(findOffset({ a: new Float32Array(0), b: silence, sampleRate: RATE })).toEqual({ offset: 0, confidence: 0 });
	});
});
