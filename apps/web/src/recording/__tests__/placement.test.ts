import { describe, expect, test } from "bun:test";
import { formatElapsed, nextVoiceName, pickVoiceTrack, placeRecording } from "../placement";

const RATE = 48_000;
const base = {
	playheadSeconds: 12,
	startedAtMs: 10_000,
	stoppedAtMs: 15_000,
	firstSampleAtMs: 10_000,
	inputLatencySeconds: 0,
	sampleRate: RATE,
	frames: 5 * RATE,
};

describe("placeRecording", () => {
	test("sound from the countdown is cut off, so the clip begins at the playhead", () => {
		expect(placeRecording({ ...base, firstSampleAtMs: 7000, frames: 8 * RATE })).toEqual({
			startSeconds: 12,
			durationSeconds: 5,
			skipFrames: 3 * RATE,
			frames: 5 * RATE,
		});
	});

	test("the delay of the microphone is taken out", () => {
		const placed = placeRecording({ ...base, firstSampleAtMs: 7000, inputLatencySeconds: 0.05, frames: 9 * RATE });
		expect(placed?.startSeconds).toBe(12);
		expect(placed?.skipFrames).toBe(3.05 * RATE);
		expect(placed?.durationSeconds).toBe(5);
	});

	test("a microphone that was slower than the playhead starts its clip later", () => {
		const placed = placeRecording({ ...base, firstSampleAtMs: 10_250 });
		expect(placed?.skipFrames).toBe(0);
		expect(placed?.startSeconds).toBeCloseTo(12.25, 6);
		expect(placed?.durationSeconds).toBeCloseTo(4.75, 4);
	});

	test("sound after the stop is left out, and missing sound isn't made up", () => {
		expect(placeRecording({ ...base, frames: 6 * RATE })?.durationSeconds).toBe(5);
		expect(placeRecording({ ...base, frames: 2 * RATE })?.durationSeconds).toBe(2);
	});

	test("the clip never makes the video longer", () => {
		const placed = placeRecording({ ...base, limitSeconds: 16.5 });
		expect(placed?.durationSeconds).toBe(4.5);
	});

	test("nothing spoken gives nothing", () => {
		expect(placeRecording({ ...base, stoppedAtMs: 10_000 })).toBeNull();
		expect(placeRecording({ ...base, frames: 0 })).toBeNull();
		expect(placeRecording({ ...base, firstSampleAtMs: 7000, frames: RATE })).toBeNull();
	});
});

test("recordings are numbered after the highest one", () => {
	expect(nextVoiceName({ names: [] })).toBe("Voice 1");
	expect(nextVoiceName({ names: ["Voice 1.wav", "song.mp3", "Voice 4", "Voice over.mp3"] })).toBe("Voice 5");
});

describe("pickVoiceTrack", () => {
	const clip = (name: string, start: number, end: number) => ({ name, start, end });

	test("prefers the track that already holds voice", () => {
		const tracks = [
			{ id: "empty", isMuted: false, clips: [] },
			{ id: "voice", isMuted: false, clips: [clip("Voice 1", 0, 5)] },
		];
		expect(pickVoiceTrack({ tracks, start: 5, end: 9 })).toBe("voice");
		expect(pickVoiceTrack({ tracks, start: 4, end: 9 })).toBe("empty");
	});

	test("never uses a muted track or one with music", () => {
		const tracks = [
			{ id: "muted", isMuted: true, clips: [] },
			{ id: "music", isMuted: false, clips: [clip("song", 0, 5)] },
		];
		expect(pickVoiceTrack({ tracks, start: 10, end: 12 })).toBeNull();
	});
});

test("elapsed time reads like a clock", () => {
	expect(formatElapsed({ seconds: 0.9 })).toBe("0:00");
	expect(formatElapsed({ seconds: 75 })).toBe("1:15");
	expect(formatElapsed({ seconds: 3605 })).toBe("60:05");
});
