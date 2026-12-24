import { describe, expect, test } from "bun:test";
import { alignInside, closeGaps, keptRanges, normalizeRanges, shiftClips } from "../cut-ranges";
import { planDucking, removeDucking, type VolumeKey } from "../ducking";
import { audioFxParams } from "../params";
import { matchVoicePreset, voicePresetParams, voicePresets } from "../voice-presets";

const shape = { amountDb: 12, attack: 200, release: 400, hold: 300 };
const clip = { start: 1000, end: 11_000 };
const duck = (speech: { start: number; end: number }[], keys: VolumeKey[] = [], level = -3) =>
	planDucking({ speech, clip, shape, keys, levelAt: () => level, minDb: -60 });

describe("ducking", () => {
	test("goes down just before speech and comes back after it", () => {
		expect(duck([{ start: 3000, end: 5000 }]).map(({ time, value }) => [time, value])).toEqual([
			[1800, -3],
			[2000, -15],
			[4000, -15],
			[4400, -3],
		]);
	});

	test("stays down through short pauses", () => {
		expect(duck([{ start: 3000, end: 5000 }, { start: 5600, end: 7000 }])).toHaveLength(4);
		expect(duck([{ start: 3000, end: 5000 }, { start: 6500, end: 7000 }])).toHaveLength(8);
	});

	test("speech over the start or the end of the music needs no fade there", () => {
		expect(duck([{ start: 0, end: 3000 }]).map(({ time, value }) => [time, value])).toEqual([
			[0, -15],
			[2000, -15],
			[2400, -3],
		]);
	});

	test("speech elsewhere changes nothing", () => {
		expect(duck([{ start: 0, end: 900 }])).toEqual([]);
	});

	test("keeps the user's own keyframes, and can be taken off or redone", () => {
		const own = [
			{ id: "one", time: 100, value: -6 },
			{ id: "two", time: 3000, value: 0 },
		];
		const ducked = duck([{ start: 3000, end: 5000 }], own);
		expect(ducked.find(({ time }) => time === 3000)?.value).toBe(-12);
		expect(ducked.find(({ id }) => id === "one")?.value).toBe(-6);
		expect(removeDucking(ducked)).toEqual(own);
		expect(duck([{ start: 3000, end: 5000 }], removeDucking(ducked))).toEqual(ducked);
	});
});

describe("cutting ranges out", () => {
	const cuts = [{ start: 100, end: 200 }, { start: 400, end: 500 }];

	test("keeps what is between the cuts", () => {
		expect(keptRanges({ start: 0, end: 450 }, cuts)).toEqual([
			{ start: 0, end: 100 },
			{ start: 200, end: 400 },
		]);
		expect(keptRanges({ start: 120, end: 180 }, cuts)).toEqual([]);
		expect(normalizeRanges([{ start: 5, end: 9 }, { start: 1, end: 6 }])).toEqual([{ start: 1, end: 9 }]);
	});

	test("closes the gaps", () => {
		expect([50, 150, 200, 300, 600].map((time) => closeGaps(time, cuts))).toEqual([50, 100, 100, 200, 400]);
	});

	test("clips that move along never overlap", () => {
		const starts = shiftClips(
			[
				{ id: "music", start: 0, duration: 450 },
				{ id: "next", start: 460, duration: 50 },
				{ id: "later", start: 900, duration: 50 },
			],
			cuts,
		);
		expect(Object.fromEntries(starts)).toEqual({ music: 0, next: 450, later: 700 });
	});

	test("cuts land on frames, inside the pause", () => {
		expect(alignInside({ start: 4100, end: 12_100 }, 4000)).toEqual({ start: 8000, end: 12_000 });
		expect(alignInside({ start: 4100, end: 7900 }, 4000)).toBeNull();
		expect(alignInside({ start: 0, end: 8000 }, 4000)).toEqual({ start: 0, end: 8000 });
	});
});

describe("voice presets", () => {
	test("only use settings that exist, within their limits", () => {
		const known = new Map(audioFxParams.map((param) => [param.key, param]));
		for (const preset of voicePresets) {
			for (const [key, value] of Object.entries(preset.params)) {
				const param = known.get(key);
				expect(param).toBeDefined();
				if (param?.type !== "number") continue;
				expect(value).toBeGreaterThanOrEqual(param.min ?? Number.NEGATIVE_INFINITY);
				expect(value).toBeLessThanOrEqual(param.max ?? Number.POSITIVE_INFINITY);
			}
		}
	});

	test("are recognised again after they are applied", () => {
		for (const preset of voicePresets) {
			expect(matchVoicePreset({ volume: -4, "audio.pan": 20, ...voicePresetParams(preset) })?.id).toBe(preset.id);
		}
		expect(matchVoicePreset({ "audio.eq.low": 1.5 })).toBeUndefined();
	});
});
