import { describe, expect, test } from "bun:test";
import { rms, sine, staticSound, toneLevel } from "@/audio-fx/__tests__/signals";
import { ClipStream } from "@/audio-fx/clip-stream";
import { BufferSource } from "@/audio-fx/dsp/sample-source";
import type { ClipPlan, MixPlan } from "@/audio-fx/engine/plan";
import { planAtSpeed } from "../plan-at-speed";

const RATE = 48_000;

function planOf({ rate = 1, pitchRatio = null, sourceTimeAt = (time: number) => time * rate, gainAt }: {
	rate?: number;
	pitchRatio?: number | null;
	sourceTimeAt?: (time: number) => number;
	gainAt?: (time: number) => number;
}): MixPlan {
	const clip = {
		id: "a",
		trackId: "t",
		key: "a",
		file: { key: "file", load: () => Promise.reject(new Error("not needed")) },
		timing: { start: 2, end: 6, clipStart: 2, sourceTimeAt, pitchRatio },
		sound: staticSound({}, gainAt),
	} satisfies ClipPlan;
	return { clips: [clip], tracks: [{ id: "t", volumeDb: -3, pan: 0 }], masterVolumeDb: 0 };
}

async function listen({ plan, speed }: { plan: MixPlan; speed: number }) {
	const sped = planAtSpeed({ plan, speed });
	const [clip] = sped.clips;
	const file = sine({ frequency: 500, seconds: 12, sampleRate: RATE, gain: 0.5 });
	const stream = new ClipStream({ timing: clip.timing, sound: clip.sound, source: new BufferSource(RATE, file), sampleRate: RATE });
	await stream.seek(stream.startFrame);
	const chunk = await stream.next(RATE * 10);
	return { start: stream.startFrame / RATE, samples: chunk?.block.left ?? new Float32Array(0) };
}

const middle = (samples: Float32Array) => ({ samples, sampleRate: RATE, from: RATE / 2, to: Math.round(RATE * 1.5) });

describe("sound at double speed", () => {
	test("takes half the time and keeps its pitch", async () => {
		const { start, samples } = await listen({ plan: planOf({}), speed: 2 });
		expect(start).toBe(1);
		expect(samples.length).toBe(2 * RATE);
		expect(toneLevel({ ...middle(samples), frequency: 500 })).toBeGreaterThan(0.4);
		expect(toneLevel({ ...middle(samples), frequency: 1000 })).toBeLessThan(0.05);
	});

	test("a clip that is sped up without keeping its pitch still sounds as high as before", async () => {
		const { samples } = await listen({ plan: planOf({ rate: 1.5 }), speed: 2 });
		expect(toneLevel({ ...middle(samples), frequency: 750 })).toBeGreaterThan(0.4);
	});

	test("a clip with its own pitch keeps that", async () => {
		const { samples } = await listen({ plan: planOf({ rate: 1.5, pitchRatio: 1 }), speed: 2 });
		expect(toneLevel({ ...middle(samples), frequency: 500 })).toBeGreaterThan(0.4);
	});

	test("fades happen at the same moment of the clip", async () => {
		const { samples } = await listen({ plan: planOf({ gainAt: (time) => (time < 2 ? 0 : 1) }), speed: 2 });
		expect(rms(samples, 0, RATE * 0.9)).toBeLessThan(0.01);
		expect(rms(samples, RATE * 1.1, RATE * 1.9)).toBeGreaterThan(0.3);
	});

	test("a speed ramp has no single pitch to keep", () => {
		const [clip] = planAtSpeed({ plan: planOf({ sourceTimeAt: (time) => time + time * time }), speed: 2 }).clips;
		expect(clip.timing.pitchRatio).toBeNull();
		expect(clip.timing.sourceTimeAt(1)).toBe(6);
	});
});

test("normal speed changes nothing, other speeds count as another version of the clip", () => {
	const plan = planOf({});
	expect(planAtSpeed({ plan, speed: 1 })).toBe(plan);
	const sped = planAtSpeed({ plan, speed: 2 });
	expect(sped.clips[0].key).not.toBe(plan.clips[0].key);
	expect(sped.tracks).toBe(plan.tracks);
});
