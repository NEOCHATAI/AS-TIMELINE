import { describe, expect, test } from "bun:test";
import { readTimeline } from "../read";
import { framesToTicks, ticksPerFrame } from "../time";
import type { ExchangeFormat, ExchangeTimeline } from "../types";
import { Warnings } from "../warnings";
import { FORMAT_FILES, writeTimeline } from "../write";
import { comparable, RATES, sampleTimeline } from "./sample-timeline";

function roundTrip({ format, timeline }: { format: ExchangeFormat; timeline: ExchangeTimeline }) {
	const text = writeTimeline({ format, timeline, warnings: new Warnings() });
	const warnings = new Warnings();
	const result = readTimeline({
		source: text,
		fileName: `test.${FORMAT_FILES[format].extension}`,
		warnings,
	});
	return { ...result, text, warnings: warnings.list() };
}

/** Same clips, with times within a frame and everything else close enough. */
function expectSame({ actual, expected }: { actual: ExchangeTimeline; expected: ExchangeTimeline }) {
	const frame = ticksPerFrame(expected.rate);
	const got = comparable(actual);
	const want = comparable(expected);
	expect(got.map(({ kind, clips }) => [kind, clips.length])).toEqual(
		want.map(({ kind, clips }) => [kind, clips.length]),
	);
	for (const [trackIndex, track] of want.entries()) {
		const other = got[trackIndex];
		expect(other.enabled).toBe(track.enabled);
		expect(other.muted).toBe(track.muted);
		for (const [index, clip] of track.clips.entries()) {
			const match = other.clips[index];
			const label = `track ${trackIndex} clip ${index}`;
			const near = (key: "start" | "duration" | "sourceStart", within = frame) => {
				if (Math.abs(match[key] - clip[key]) > within + 1) {
					throw new Error(`${label}: ${key} is ${match[key] / frame} frames, expected ${clip[key] / frame}`);
				}
			};
			near("start");
			near("duration");
			near("sourceStart", frame * Math.max(1, clip.speed));
			expect([label, match.media, match.title, match.enabled]).toEqual([label, clip.media, clip.title, clip.enabled]);
			expect(match.speed).toBeCloseTo(clip.speed, 2);
			expect(match.opacity).toBeCloseTo(clip.opacity, 2);
			expect([label, match.audio?.muted]).toEqual([label, clip.audio?.muted]);
			if (clip.audio && !clip.audio.muted) {
				expect(match.audio?.volumeDb ?? Number.NaN).toBeCloseTo(clip.audio.volumeDb, 1);
			}
			for (const key of ["x", "y", "scaleX", "scaleY", "rotation"] as const) {
				if (Math.abs(match.transform[key] - clip.transform[key]) > 0.51) {
					throw new Error(`${label}: ${key} is ${match.transform[key]}, expected ${clip.transform[key]}`);
				}
			}
			expect(match.transform.scaleX).toBeCloseTo(clip.transform.scaleX, 2);
		}
		expect(other.transitions.map(({ type, from, to }) => ({ type, from, to }))).toEqual(
			track.transitions.map(({ type, from, to }) => ({ type, from, to })),
		);
		for (const [index, transition] of track.transitions.entries()) {
			const length = other.transitions[index].inOffset + other.transitions[index].outOffset;
			expect(Math.abs(length - transition.inOffset - transition.outOffset)).toBeLessThanOrEqual(frame + 1);
		}
	}
}

for (const format of ["otio", "fcp7xml", "fcpxml"] as const) {
	describe(`${format} round trip`, () => {
		for (const { label, rate } of RATES) {
			test(label, () => {
				const timeline = sampleTimeline(rate);
				const result = roundTrip({ format, timeline });
				expect(result.format).toBe(format);
				expect(result.warnings).toEqual([]);
				expect(result.timeline.rate).toEqual(rate);
				expect(result.timeline.dropFrame).toBe(timeline.dropFrame);
				expect(result.timeline.size).toEqual(timeline.size);
				expect(result.timeline.name).toBe(timeline.name);
				expectSame({ actual: result.timeline, expected: timeline });
				expect(result.timeline.markers.map(({ time, name, note }) => ({ time, name, note }))).toEqual(
					timeline.markers.map(({ time, name, note }) => ({ time, name, note })),
				);
				const paths = (from: ExchangeTimeline) =>
					from.media.map(({ name, path, kind }) => ({ name, path, kind })).sort((a, b) => a.name.localeCompare(b.name));
				expect(paths(result.timeline)).toEqual(paths(timeline));
			});
		}
	});
}

/** What an EDL can hold: the main track and two sound tracks, no looks. */
function edlPart(timeline: ExchangeTimeline): ExchangeTimeline {
	const [main, , , music] = timeline.tracks;
	return {
		...timeline,
		tracks: [
			{ ...main, clips: main.clips.map((clip) => ({ ...clip, audio: clip.audio?.muted ? null : clip.audio && { volumeDb: 0, muted: false } })) },
			{ ...music, clips: music.clips.map((clip) => ({ ...clip, audio: { volumeDb: 0, muted: false } })) },
		],
	};
}

describe("edl round trip", () => {
	for (const { label, rate } of RATES) {
		test(label, () => {
			const timeline = sampleTimeline(rate);
			const result = roundTrip({ format: "edl", timeline });
			expect(result.warnings).toEqual([]);
			expect(result.timeline.rate).toEqual(rate);
			expect(result.timeline.dropFrame).toBe(timeline.dropFrame);
			expect(result.timeline.size).toEqual(timeline.size);
			expect(result.timeline.name).toBe(timeline.name);
			expectSame({ actual: result.timeline, expected: edlPart(timeline) });
			expect(result.timeline.markers.map(({ time, name }) => ({ time, name }))).toEqual([
				{ time: 0, name: "Start" },
				{ time: timeline.markers[1].time, name: "Harbour - Check the grade" },
			]);
		});
	}

	test("says what was left out", () => {
		const warnings = new Warnings();
		writeTimeline({ format: "edl", timeline: sampleTimeline(RATES[1].rate), warnings });
		expect(warnings.list().join("\n")).toMatch(/3 clips on the tracks above it were left out/);
	});
});

for (const format of ["srt", "vtt"] as const) {
	describe(`${format} round trip`, () => {
		for (const { label, rate } of RATES) {
			test(label, () => {
				const { timeline } = roundTrip({ format, timeline: sampleTimeline(rate) });
				const [caption] = timeline.tracks[0].clips;
				expect(timeline.tracks[0].clips).toHaveLength(1);
				expect(caption.title?.text).toBe("Hello & welcome\nto the harbour");
				expect(Math.abs(caption.start - framesToTicks(10, rate))).toBeLessThanOrEqual(60);
				expect(Math.abs(caption.duration - framesToTicks(48, rate))).toBeLessThanOrEqual(120);
			});
		}
	});
}
