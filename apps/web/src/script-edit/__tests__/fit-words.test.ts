import { describe, expect, test } from "bun:test";
import { fitWords, voicedShare } from "../fit-words";

const RATE = 16_000;

/** Repeats every time, unlike Math.random. */
function noise(seed: number) {
	let state = seed;
	return () => {
		state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
		return (state / 1_073_741_824 - 1) as number;
	};
}

type Part = [kind: "voice" | "breath", from: number, to: number, level?: number];

/** A quiet room with voices (a 120 Hz hum with overtones) and breaths (hiss) in it. */
function record({ seconds, parts, room = 0.001 }: { seconds: number; parts: Part[]; room?: number }): Float32Array {
	const hiss = noise(7);
	const samples = Float32Array.from({ length: seconds * RATE }, () => hiss() * room);
	for (const [kind, from, to, level = 0.2] of parts) {
		for (let i = Math.round(from * RATE); i < to * RATE; i++) {
			const time = i / RATE;
			const edge = Math.min(1, (time - from) / 0.01, (to - time) / 0.01);
			const voice = [1, 2, 3, 4, 5].reduce((sum, harmonic) => sum + Math.sin(2 * Math.PI * 120 * harmonic * time) / harmonic, 0) / 2;
			samples[i] += (kind === "voice" ? voice : hiss()) * level * edge;
		}
	}
	return samples;
}

const word = (text: string, start: number, end: number) => ({ text, start, end });
const fit = (samples: Float32Array, words: ReturnType<typeof word>[]) => fitWords({ words, samples, sampleRate: RATE });

describe("fitting words to the sound", () => {
	test("finds the real pause when the times are off", () => {
		const samples = record({ seconds: 3, parts: [["voice", 0.5, 1], ["voice", 1.4, 2]] });
		const [one, two] = fit(samples, [word("one", 0.4, 1.15), word("two", 1.25, 1.9)]);
		expect(one.start).toBeCloseTo(0.5, 1);
		expect(one.end).toBeCloseTo(1, 1);
		expect(two.start).toBeCloseTo(1.4, 1);
		expect(one.after).toEqual(two.before);
		expect(one.after[0]).toBeCloseTo(1, 1);
		expect(one.after[1]).toBeCloseTo(1.4, 1);
		expect(one.before[0]).toBe(0);
		expect(two.after[1]).toBe(3);
	});

	test("finds an \"um\" no word covers, with quiet on both sides", () => {
		const samples = record({ seconds: 4, parts: [["voice", 0.5, 1], ["voice", 1.5, 1.9], ["voice", 2.4, 3]] });
		const found = fit(samples, [word("so", 0.5, 1), word("today", 2.4, 3)]);
		expect(found.map(({ text }) => text)).toEqual(["so", "", "today"]);
		const [so, um, today] = found;
		expect(um.start).toBeCloseTo(1.5, 1);
		expect(um.end).toBeCloseTo(1.9, 1);
		expect(um.before).toEqual(so.after);
		expect(um.after).toEqual(today.before);
		expect(um.before[1]).toBeCloseTo(1.5, 1);
		expect(um.after[0]).toBeCloseTo(1.9, 1);
	});

	test("finds one at the very start and the very end", () => {
		const samples = record({ seconds: 3, parts: [["voice", 0, 0.4], ["voice", 1, 1.5], ["voice", 2.5, 3]] });
		expect(fit(samples, [word("hello", 1, 1.5)]).map(({ text, start }) => [text, Math.round(start * 10) / 10])).toEqual([["", 0], ["hello", 1], ["", 2.5]]);
	});

	test("finds one that a word next to it took in", () => {
		const samples = record({ seconds: 4, parts: [["voice", 0.5, 0.75], ["voice", 1.3, 1.55], ["voice", 2.2, 2.65]] });
		for (const words of [[word("so", 0.5, 0.75), word("today", 1.3, 2.65)], [word("so", 0.5, 2.1), word("today", 2.1, 2.65)]]) {
			const found = fit(samples, words);
			expect(found.map(({ text }) => text)).toEqual(["so", "", "today"]);
			expect(found[0].end).toBeCloseTo(0.75, 1);
			expect(found[2].start).toBeCloseTo(2.2, 1);
		}
	});

	test("takes a breath for a pause, and doesn't cut in it", () => {
		const samples = record({ seconds: 4, parts: [["voice", 0.5, 1], ["breath", 1.2, 1.6, 0.05], ["voice", 2.4, 3]] });
		const found = fit(samples, [word("so", 0.5, 1), word("today", 2.4, 3)]);
		expect(found.map(({ text }) => text)).toEqual(["so", "today"]);
		expect(found[0].after[0]).toBeCloseTo(1.6, 1);
	});

	test("parts words that run into each other at the dip between them", () => {
		const samples = record({ seconds: 3, parts: [["voice", 0.5, 1.02], ["voice", 1, 1.6], ["voice", 1.6, 2.2]] });
		// 20 dB down for 40 ms, 60 ms after the time that is given.
		for (let i = 1.1 * RATE; i < 1.14 * RATE; i++) samples[i] *= 0.1;
		const [, second] = fit(samples, [word("good", 0.5, 1.06), word("morning", 1.06, 1.6), word("all", 1.6, 2.2)]);
		expect(second.before[0]).toBeGreaterThanOrEqual(1.1);
		expect(second.before[1]).toBeLessThanOrEqual(1.14);
	});

	test("leaves room for every word when there is no dip at all", () => {
		const samples = record({ seconds: 3, parts: [["voice", 0.2, 2.8]] });
		const words = "a b c d e f g h".split(" ").map((text, index) => word(text, 0.2 + index * 0.3, 0.5 + index * 0.3));
		const found = fit(samples, words);
		expect(found).toHaveLength(8);
		for (const [index, { start, end }] of found.entries()) {
			expect(end - start).toBeGreaterThan(0.1);
			if (index > 0) expect(start).toBeGreaterThanOrEqual(found[index - 1].end - 0.001);
		}
	});

	test("drops words that were made up in silence", () => {
		const samples = record({ seconds: 6, parts: [["voice", 0.5, 1]] });
		expect(fit(samples, [word("hello", 0.5, 1), word("Thanks", 3, 3.5), word("bye", 4, 4.2)]).map(({ text }) => text)).toEqual(["hello"]);
	});

	test("copes with music under the talking, times past the end and no words", () => {
		const loud = record({ seconds: 3, parts: [["voice", 0, 3, 0.1], ["voice", 0.5, 1], ["voice", 1.5, 2]] });
		expect(fit(loud, [word("one", 0.5, 1), word("two", 1.5, 2)]).map(({ text }) => text)).toEqual(["one", "two"]);
		const short = record({ seconds: 1, parts: [["voice", 0.5, 1]] });
		expect(fit(short, [word("end", 0.5, 1.6), word("ghost", 1.5, 2)]).map(({ text, end }) => [text, end])).toEqual([["end", 1]]);
		expect(fit(short, [])).toEqual([]);
	});
});

test("tells a voice from a breath", () => {
	const samples = record({ seconds: 2, parts: [["voice", 0.2, 0.8], ["breath", 1.2, 1.8]] });
	expect(voicedShare({ samples, sampleRate: RATE, start: 0.2, end: 0.8 })).toBeGreaterThan(0.9);
	expect(voicedShare({ samples, sampleRate: RATE, start: 1.2, end: 1.8 })).toBeLessThan(0.2);
});
