import { describe, expect, test } from "bun:test";
import { ClipStream, learnNoise, type ClipTiming } from "../clip-stream";
import { BufferSource } from "../dsp/sample-source";
import { TimeStretchSource } from "../dsp/time-stretch";
import { planEdges, rampsGain, type EdgeClip } from "../edges";
import { db, largestStep, noise, rms, sine, staticSound, toneLevel } from "./signals";
import type { ParamValues } from "@/params";

const RATE = 48_000;

function timing(overrides: Partial<ClipTiming> & { rate?: number; trimStart?: number }): ClipTiming {
	const { rate = 1, trimStart = 0, ...rest } = overrides;
	return {
		start: 0,
		end: 2,
		clipStart: rest.start ?? 0,
		sourceTimeAt: (time) => trimStart + time * rate,
		pitchRatio: null,
		...rest,
	};
}

async function collect({
	timing: when,
	source,
	params = {},
	sampleRate = RATE,
	from,
	pieces = [4096],
	gainAt,
}: {
	timing: ClipTiming;
	source: BufferSource;
	params?: ParamValues;
	sampleRate?: number;
	from?: number;
	pieces?: number[];
	gainAt?: (time: number) => number;
}) {
	const sound = staticSound(params, gainAt);
	const noiseProfile = sound.peak.denoise > 0 ? await learnNoise({ timing: when, source }) : undefined;
	const stream = new ClipStream({ timing: when, sound, source, noise: noiseProfile, sampleRate });
	await stream.seek(from ?? stream.startFrame);
	const parts: Float32Array[] = [];
	for (let piece = 0; ; piece++) {
		const chunk = await stream.next(pieces[piece % pieces.length]);
		if (!chunk) break;
		parts.push(chunk.block.left);
	}
	const out = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}

describe("clip stream", () => {
	test("a plain clip is a sample-exact copy of its part of the file", async () => {
		const file = noise({ length: RATE * 4, gain: 0.8 });
		const out = await collect({
			timing: timing({ start: 1.23, end: 2.73, trimStart: 0.5 }),
			source: new BufferSource(RATE, file),
			pieces: [2048, 13, 9000],
		});
		expect(out.length).toBe(1.5 * RATE);
		const offset = Math.round(0.5 * RATE);
		expect(out).toEqual(file.slice(offset, offset + out.length));
	});

	test("two halves of a cut join without a seam, even between samples", async () => {
		const file = sine({ frequency: 700, seconds: 3, sampleRate: RATE, gain: 0.5 });
		const cut = 1.000_013;
		const source = () => new BufferSource(RATE, file);
		const first = await collect({ timing: timing({ start: 0, end: cut }), source: source() });
		const second = await collect({
			timing: timing({ start: cut, end: 2, trimStart: cut }),
			source: source(),
		});
		const joined = new Float32Array(first.length + second.length);
		joined.set(first);
		joined.set(second, first.length);
		expect(joined).toEqual(file.slice(0, joined.length));
	});

	test("converting the sample rate keeps pitch and level, and adds no clicks", async () => {
		const file = sine({ frequency: 1000, seconds: 3, sampleRate: 44_100, gain: 0.5 });
		const out = await collect({
			timing: timing({ end: 2 }),
			source: new BufferSource(44_100, file),
			pieces: [1000, 333],
		});
		const expected = sine({ frequency: 1000, seconds: 2, sampleRate: RATE, gain: 0.5 });
		let worst = 0;
		for (let i = 200; i < out.length - 200; i++) worst = Math.max(worst, Math.abs(out[i] - expected[i]));
		expect(db(worst)).toBeLessThan(-60);
	});

	test("speeding up without pitch correction raises the pitch and does not alias", async () => {
		const low = await collect({
			timing: timing({ end: 1, rate: 2 }),
			source: new BufferSource(RATE, sine({ frequency: 1000, seconds: 3, sampleRate: RATE, gain: 0.5 })),
		});
		expect(toneLevel({ samples: low, frequency: 2000, sampleRate: RATE, from: 4800, to: 43_200 })).toBeCloseTo(0.5, 2);
		// 20 kHz would become 40 kHz and fold back to 8 kHz.
		const high = await collect({
			timing: timing({ end: 1, rate: 2 }),
			source: new BufferSource(RATE, sine({ frequency: 20_000, seconds: 3, sampleRate: RATE, gain: 0.5 })),
		});
		expect(db(rms(high, 4800, 43_200) / 0.35)).toBeLessThan(-60);
	});

	test("starting in the middle gives the same samples as playing from the top", async () => {
		const file = noise({ length: RATE * 4, gain: 0.5 });
		for (const params of [
			{ "audio.eq.low": 6, "audio.lowCut": 100 },
			{ "audio.compressor.enabled": true, "audio.delay.mix": 30, "audio.delay.time": 120, "audio.delay.feedback": 10 },
			{ "audio.robot": 100 },
		] satisfies ParamValues[]) {
			for (const sampleRate of [RATE, 44_100]) {
				const options = { timing: timing({ end: 3 }), params, sampleRate };
				const whole = await collect({ ...options, source: new BufferSource(RATE, file) });
				const from = Math.round(1.7 * sampleRate);
				const late = await collect({ ...options, source: new BufferSource(RATE, file), from });
				expect(late.length).toBe(whole.length - from);
				let worst = 0;
				// The robot's buzz has its own rhythm, so only its level has to match.
				for (let i = 0; i < 20_000 && !("audio.robot" in params); i++) {
					worst = Math.max(worst, Math.abs(late[i] - whole[from + i]));
				}
				expect(worst).toBeLessThan(0.003);
				expect(Math.abs(db(rms(late, 0, 20_000) / rms(whole, from, from + 20_000)))).toBeLessThan(1);
			}
		}
	});

	test("a pitch change keeps the length and moves the note", async () => {
		const file = sine({ frequency: 440, seconds: 4, sampleRate: RATE, gain: 0.5 });
		for (const semitones of [-12, -5, 7, 12]) {
			const ratio = 2 ** (semitones / 12);
			const out = await collect({
				timing: timing({ end: 2, pitchRatio: ratio }),
				source: new BufferSource(RATE, file),
			});
			expect(out.length).toBe(2 * RATE);
			const level = toneLevel({ samples: out, frequency: 440 * ratio, sampleRate: RATE, from: 9600, to: 14_400 });
			expect(db(level / 0.5)).toBeGreaterThan(-1.5);
			expect(largestStep(out)).toBeLessThan(0.5 * 2 * Math.PI * 440 * ratio * 1.5 / RATE);
		}
	});

	test("a slower clip that keeps its pitch still hits its words on time", async () => {
		// Clicks at 0.5 s steps in the source land twice as far apart at half speed.
		const file = new Float32Array(RATE * 3);
		for (let k = 1; k < 5; k++) {
			file.set(sine({ frequency: 2000, seconds: 0.03, sampleRate: RATE, gain: 0.8 }), Math.round(k * 0.5 * RATE));
		}
		const out = await collect({
			timing: timing({ end: 4, rate: 0.5, pitchRatio: 1 }),
			source: new BufferSource(RATE, file),
		});
		for (const at of [1, 2, 3]) {
			const near = rms(out, Math.round((at - 0.02) * RATE), Math.round((at + 0.08) * RATE));
			const far = rms(out, Math.round((at + 0.3) * RATE), Math.round((at + 0.6) * RATE));
			expect(near).toBeGreaterThan(0.1);
			expect(far).toBeLessThan(0.001);
		}
	});

	test("stretching by nothing is an exact copy", async () => {
		const file = noise({ length: RATE * 2, gain: 0.5 });
		const stretch = new TimeStretchSource(new BufferSource(RATE, file), (frame) => frame);
		const target = { left: new Float32Array(20_000), right: new Float32Array(20_000) };
		await stretch.read({ start: 5000, length: 20_000, target });
		let worst = 0;
		for (let i = 0; i < 20_000; i++) worst = Math.max(worst, Math.abs(target.left[i] - file[5000 + i]));
		expect(worst).toBeLessThan(1e-6);
	});

	test("noise reduction removes hiss and keeps the voice", async () => {
		const file = noise({ length: RATE * 6, gain: 0.02 });
		const voice = sine({ frequency: 300, seconds: 1, sampleRate: RATE, gain: 0.3 });
		for (const at of [1, 3, 5]) for (let i = 0; i < voice.length; i++) file[at * RATE + i] += voice[i];
		const source = () => new BufferSource(RATE, file);
		const out = await collect({ timing: timing({ end: 6 }), source: source(), params: { "audio.denoise": 100 } });
		const change = (from: number, to: number) => db(rms(out, from * RATE, to * RATE) / rms(file, from * RATE, to * RATE));
		expect(change(2.3, 2.8)).toBeLessThan(-18);
		const kept = toneLevel({ samples: out, frequency: 300, sampleRate: RATE, from: 3.2 * RATE, to: 3.8 * RATE });
		expect(Math.abs(db(kept / 0.3))).toBeLessThan(0.5);
		// Starting mid-clip lands on the same frame grid.
		const late = await collect({ timing: timing({ end: 6 }), source: source(), params: { "audio.denoise": 100 }, from: 3.5 * RATE });
		let worst = 0;
		for (let i = 0; i < RATE; i++) worst = Math.max(worst, Math.abs(late[i] - out[3.5 * RATE + i]));
		expect(worst).toBeLessThan(0.02);
	});
});

const edgeClip = (overrides: Partial<EdgeClip> & { id: string }): EdgeClip => ({
	start: 0,
	duration: 5,
	isAudible: true,
	headroom: 0,
	tailroom: 0,
	fadeIn: 0,
	fadeInCurve: "smooth",
	fadeOut: 0,
	fadeOutCurve: "smooth",
	...overrides,
});

describe("edges", () => {
	test("clips without fades or transitions are left alone", () => {
		const edges = planEdges([edgeClip({ id: "a", tailroom: 3 }), edgeClip({ id: "b", start: 5, headroom: 3 })]);
		for (const id of ["a", "b"]) expect(edges.get(id)).toEqual({ head: 0, tail: 0, ramps: [] });
	});

	test("a transition crossfades at equal power through the first clip's handle", () => {
		const edges = planEdges([
			edgeClip({ id: "b", start: 5 }),
			edgeClip({ id: "a", tailroom: 3, transitionAfter: 1, fadeOut: 2 }),
		]);
		const a = edges.get("a");
		const b = edges.get("b");
		expect(a?.tail).toBe(1);
		for (let time = 5; time <= 6; time += 0.1) {
			const power = rampsGain(a?.ramps ?? [], time) ** 2 + rampsGain(b?.ramps ?? [], time - 5) ** 2;
			expect(power).toBeCloseTo(1, 8);
		}
		expect(rampsGain(a?.ramps ?? [], 4.9)).toBe(1);
		expect(rampsGain(b?.ramps ?? [], 1.01)).toBe(1);
	});

	test("without spare recording there is nothing to fade through, so it stays a cut", () => {
		const edges = planEdges([edgeClip({ id: "a", transitionAfter: 1 }), edgeClip({ id: "b", start: 5 })]);
		expect(edges.get("b")?.ramps).toEqual([]);
	});

	test("facing fades on touching clips become one crossfade across the cut", () => {
		const edges = planEdges([
			edgeClip({ id: "a", fadeOut: 1, tailroom: 0.5 }),
			edgeClip({ id: "b", start: 5, fadeIn: 1, headroom: 4 }),
		]);
		const a = edges.get("a");
		const b = edges.get("b");
		expect(a?.tail).toBe(0.5);
		expect(b?.head).toBe(1);
		for (let time = 4; time <= 5.5; time += 0.05) {
			const power = rampsGain(a?.ramps ?? [], time) ** 2 + rampsGain(b?.ramps ?? [], time - 5) ** 2;
			expect(power).toBeCloseTo(1, 8);
		}
	});

	test("ordinary fades run inside the clip and share a short one", () => {
		const ramps = planEdges([edgeClip({ id: "a", duration: 1, fadeIn: 2, fadeOut: 2, fadeInCurve: "linear" })]).get("a")?.ramps ?? [];
		expect(rampsGain(ramps, 0)).toBe(0);
		expect(rampsGain(ramps, 0.25)).toBeCloseTo(0.5, 8);
		expect(rampsGain(ramps, 0.5)).toBeCloseTo(1, 8);
		expect(rampsGain(ramps, 1)).toBeCloseTo(0, 8);
	});
});
