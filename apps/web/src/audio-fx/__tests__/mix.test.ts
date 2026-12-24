import { describe, expect, test } from "bun:test";
import { ClipStream, type ClipTiming } from "../clip-stream";
import { BufferSource } from "../dsp/sample-source";
import type { AudioFile } from "../engine/file-source";
import { mixPlan } from "../engine/mix";
import type { ClipPlan, MixPlan } from "../engine/plan";
import { noise, rms, staticSound } from "./signals";

const RATE = 48_000;
const file: AudioFile = { key: "test", load: () => Promise.reject(new Error("not used")) };

const clip = (
	id: string,
	{ start, end, trackId = "a", fx = {}, pitchRatio = null }: {
		start: number;
		end: number;
		trackId?: string;
		fx?: Parameters<typeof staticSound>[0];
		pitchRatio?: number | null;
	},
): ClipPlan => {
	const timing: ClipTiming = {
		start,
		end,
		clipStart: start,
		sourceTimeAt: (time) => time,
		pitchRatio,
	};
	return { id, trackId, key: id, file, timing, sound: staticSound(fx) };
};

const sound = noise({ length: RATE * 4, gain: 0.2 });

async function render(plan: MixPlan, chunkFrames: number, startFrame = 0, endFrame = RATE * 3) {
	const left = new Float32Array(endFrame - startFrame);
	const right = new Float32Array(endFrame - startFrame);
	let offset = 0;
	for await (const block of mixPlan({
		plan,
		range: { startFrame, endFrame },
		sampleRate: RATE,
		chunkFrames,
		open: async ({ timing, sound: clipSound }) =>
			new ClipStream({
				timing,
				sound: clipSound,
				source: new BufferSource(RATE, sound),
				sampleRate: RATE,
			}),
	})) {
		left.set(block.left, offset);
		right.set(block.right, offset);
		offset += block.left.length;
	}
	expect(offset).toBe(left.length);
	return { left, right };
}

const difference = (a: Float32Array, b: Float32Array) =>
	a.reduce((most, value, index) => Math.max(most, Math.abs(value - b[index])), 0);

const flat = { volumeDb: 0, pan: 0 };

describe("mixing in pieces", () => {
	const plan: MixPlan = {
		masterVolumeDb: -3,
		tracks: [
			{ id: "a", volumeDb: -6, pan: -0.4 },
			{ id: "b", volumeDb: 2, pan: 0.7 },
		],
		clips: [
			clip("reverb", {
				start: 0.1,
				end: 1.2,
				fx: { "audio.reverb.mix": 40, "audio.compressor.enabled": true, "audio.eq.low": 6 },
			}),
			clip("gate", {
				start: 0.7,
				end: 2.9,
				trackId: "b",
				fx: { "audio.gate.enabled": true, "audio.delay.mix": 30, "audio.robot": 50 },
			}),
			clip("pitch", { start: 1.3, end: 2.2, pitchRatio: 1.25 }),
		],
	};

	test("the size of the pieces never shows, effects and tails included", async () => {
		const whole = await render(plan, RATE * 3);
		for (const size of [1000, 48_000, 70_001]) {
			const pieces = await render(plan, size);
			expect(difference(pieces.left, whole.left)).toBeLessThan(1e-6);
			expect(difference(pieces.right, whole.right)).toBeLessThan(1e-6);
		}
	});

	test("a plain clip comes out sample for sample", async () => {
		const plain: MixPlan = {
			masterVolumeDb: 0,
			tracks: [{ id: "a", ...flat }],
			clips: [clip("plain", { start: 0.5, end: 1.5 })],
		};
		const { left, right } = await render(plain, 5000);
		expect(difference(left.subarray(24_000, 72_000), sound.subarray(0, 48_000))).toBe(0);
		expect(difference(right, left)).toBe(0);
		expect(rms(left.subarray(0, 24_000))).toBe(0);
		expect(rms(left.subarray(72_000))).toBe(0);
	});

	test("rendering a part gives that part of the whole", async () => {
		const plain: MixPlan = {
			masterVolumeDb: -1,
			tracks: [{ id: "a", volumeDb: 0, pan: 0.2 }],
			clips: [clip("one", { start: 0, end: 2 }), clip("two", { start: 1, end: 2.5 })],
		};
		const whole = await render(plain, 48_000);
		const part = await render(plain, 48_000, 40_000, 100_000);
		expect(difference(part.left, whole.left.subarray(40_000, 100_000))).toBeLessThan(1e-7);
		expect(difference(part.right, whole.right.subarray(40_000, 100_000))).toBeLessThan(1e-7);
	});
});
