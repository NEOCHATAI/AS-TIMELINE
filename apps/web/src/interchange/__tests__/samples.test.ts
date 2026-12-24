import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { importTimeline, isTimelineFileName, placeTimeline } from "../import";
import { readTimeline, type ReadOptions } from "../read";
import { ticksPerFrame } from "../time";
import { Warnings } from "../warnings";
import { expectValid } from "./expect-valid";

function read(name: string, options?: ReadOptions) {
	const warnings = new Warnings();
	const source = readFileSync(join(import.meta.dir, "fixtures/opentimelineio", name), "utf8");
	const result = readTimeline({ source, fileName: name, options, warnings });
	const frame = ticksPerFrame(result.timeline.rate);
	const frames = (ticks: number) => Math.round(ticks / frame);
	return {
		...result,
		warnings: warnings.list(),
		tracks: result.timeline.tracks.map(({ kind, enabled, clips, transitions }) => ({
			kind,
			enabled,
			clips: clips.map((clip) => [
				clip.title ? "title" : clip.name,
				frames(clip.start),
				frames(clip.duration),
				frames(clip.sourceStart),
			]),
			transitions: transitions.map(({ type, inOffset, outOffset }) => [type, frames(inOffset + outOffset)]),
		})),
	};
}

describe("files written by Premiere Pro", () => {
	test("a sequence with a nest, transitions, linked sound and markers", () => {
		const { timeline, tracks, warnings } = read("premiere_example.xml");
		expect(timeline.rate).toEqual({ numerator: 30, denominator: 1 });
		expect(timeline.size).toEqual({ width: 1280, height: 720 });
		expect(tracks.filter(({ kind }) => kind === "video").map(({ clips }) => clips)).toEqual([
			[["sc01_sh010_anim.mov", 536, 100, 0]],
			[
				["sc01_sh010_anim.mov", 13, 100, 0],
				["sc01_sh020_anim.mov", 165, 157, 0],
				["sc01_sh030_anim.mov", 322, 235, 0],
				["sc01_sh010_anim.mov", 636, 100, 0],
				["sc01_sh030_anim.mov", 736, 220, 0],
			],
			[
				["sc01_master_layerA_sh030_temp.mov", 956, 196, 34],
				["sc01_sh010_anim.mov", 1152, 94, 6],
			],
		]);
		expect(tracks[1].transitions).toEqual([["fade", 19]]);
		expect(tracks[2].transitions).toEqual([["fade", 25]]);
		expect(timeline.media.find(({ name }) => name === "track_08.wav")).toMatchObject({
			path: "D:/media/track_08.wav",
			kind: "audio",
			duration: 792_000,
			sampleRate: 48000,
		});
		expect(timeline.markers.map(({ name, time }) => [name, time / 4000])).toEqual([
			["My MArker 1", 113],
			["", 298],
			["", 395],
			["dsf", 492],
		]);
		expect(warnings).toEqual([
			"1 nested sequence was unpacked onto the timeline.",
			"1 generated clip (Slug) was left out, leaving a gap of the same length.",
		]);
	});

	test("hidden clips and tracks stay hidden", () => {
		const { timeline } = read("premiere_enable_property.xml");
		expect(timeline.tracks.map(({ enabled }) => enabled)).toEqual([true, true, false]);
	});

	test("text comes in, colour mattes are listed", () => {
		const { timeline, warnings } = read("premiere_generators.xml");
		expect(timeline.rate).toEqual({ numerator: 24000, denominator: 1001 });
		expect(timeline.tracks[0].clips[0].title?.text).toStartWith("A center align Title Card\n");
		expect(warnings).toEqual([
			"8 generated clips (Slug, Color) were left out, leaving a gap of the same length.",
		]);
	});
});

describe("files written by Final Cut Pro", () => {
	test("connected clips, storylines, compound clips and split sound", () => {
		const { timeline, tracks, warnings } = read("fcpx_project.fcpxml");
		expect(timeline.name).toBe("OpenTimeline_Project");
		expect(tracks[0].clips).toEqual([
			["IMG_0715", 0, 315, 0],
			["IMG_0233", 2400, 191, 109],
			["IMG_0233", 3300, 300, 0],
			["IMG_0687", 3600, 300, 376],
			["IMG_0268", 3900, 300, 232],
			["IMG_0233", 4200, 243, 57],
		]);
		expect(tracks[2]).toMatchObject({
			clips: [
				["IMG_0513", 600, 300, 0],
				["IMG_0268", 1500, 270, 0],
				["IMG_0740", 1770, 300, 0],
			],
			transitions: [["fade", 30], ["fade", 30]],
		});
		// "Marker 3" sits before the visible part of its clip.
		expect(timeline.markers.map(({ name }) => name)).not.toContain("Marker 3");
		expect(timeline.markers).toHaveLength(7);
		expect(warnings).toEqual(["3 nested sequences were unpacked onto the timeline."]);
	});

	test("a library with several timelines lets you pick one", () => {
		const first = read("fcpx_event.fcpxml");
		expect(first.sequences).toHaveLength(2);
		expect(first.warnings[0]).toBe(
			`This file holds 2 timelines; "${first.sequences[0]}" was opened.`,
		);
		const second = read("fcpx_event.fcpxml", { sequenceIndex: 1 });
		expect(second.timeline.name).toBe(second.sequences[1]);
		expect(second.sequenceIndex).toBe(1);
	});
});

describe("OpenTimelineIO files", () => {
	test("Resolve's transform, opacity and volume", () => {
		const { timeline, warnings } = read("resolve_effects_trimmed.otio");
		const [opening] = timeline.tracks[0].clips;
		expect(opening.transform.scaleX).toBeCloseTo(2.11, 2);
		expect(opening.transform.x).toBeCloseTo(-483.04, 1);
		expect(timeline.tracks[1].clips[0].opacity).toBe(0);
		const sounds = timeline.tracks.filter(({ kind }) => kind === "audio");
		expect(sounds[0].clips.map(({ audio }) => Math.round(audio?.volumeDb ?? 0))).toEqual([-17, -9]);
		expect(warnings.join()).toMatch(/Animation on \d+ settings/);
	});

	test("transitions on the clips and at both ends of a track", () => {
		const { tracks } = read("transition_test.otio");
		expect(tracks[0].clips.map(([, start, duration]) => [start, duration])).toEqual([[0, 50], [50, 50], [100, 60]]);
		expect(tracks[0].transitions.map(([, length]) => length)).toEqual([10, 10, 20]);
	});

	test("nested stacks and tracks", () => {
		const { tracks } = read("nested_example.otio");
		expect(tracks[0].clips.map(([, start]) => start)).toEqual([0, 238, 269, 302, 331, 394, 398]);
	});

	test("generators leave a gap and a note", () => {
		expect(read("generator_reference_test.otio").warnings).toEqual([
			"1 generated clip (SMPTEBars) was left out, leaving a gap of the same length.",
		]);
	});
});

describe("edit decision lists", () => {
	const RATE_NOTE = /^EDL files don't say their frame rate\. This one was read as (\d+) fps/;

	test("dissolve", () => {
		const { tracks } = read("dissolve_test.edl");
		expect(tracks[0]).toMatchObject({
			clips: [["clip_A", 0, 9, 86501], ["clip_B", 9, 10, 86600], ["clip_B", 19, 1, 86610]],
			transitions: [["fade", 10]],
		});
	});

	test("wipe", () => {
		expect(read("wipe_test.edl").tracks[0].transitions).toEqual([["wipe-left", 10]]);
	});

	test("speed changes and freeze frames", () => {
		const { timeline } = read("speed_effects_small.edl");
		expect(timeline.tracks[0].clips.map(({ speed }) => Number(speed.toFixed(3)))).toEqual([1, 0.01, 0.01, 1, 1.983]);
	});

	test("the frame rate is guessed, said out loud, and can be overruled", () => {
		const guessed = read("25fps.edl");
		expect(RATE_NOTE.exec(guessed.warnings[0])?.[1]).toBe("25");
		const project = read("avid_example.edl", { fallbackRate: { numerator: 24000, denominator: 1001 } });
		expect(project.timeline.rate).toEqual({ numerator: 24000, denominator: 1001 });
		const forced = read("avid_example.edl", { forcedRate: { numerator: 30, denominator: 1 } });
		expect(forced.timeline.rate).toEqual({ numerator: 30, denominator: 1 });
		expect(forced.warnings).toEqual([]);
	});

	test("comments without a star, markers, and four sound channels", () => {
		const screening = read("no_spaces_test.edl");
		expect(screening.tracks[0].clips).toHaveLength(9);
		expect(screening.timeline.markers).toHaveLength(3);
		expect(read("multi_audio.edl").tracks.map(({ kind }) => kind)).toEqual(["audio", "audio"]);
	});
});

describe("every sample can be placed on the app's own tracks", () => {
	const folder = join(import.meta.dir, "fixtures/opentimelineio");
	for (const name of readdirSync(folder).filter(isTimelineFileName)) {
		test(name, async () => {
			const file = new File([readFileSync(join(folder, name))], name);
			const { sequences } = await importTimeline({ files: [file] });
			for (const sequenceIndex of sequences.keys()) {
				const { timeline } = await importTimeline({ files: [file], options: { sequenceIndex } });
				let id = 0;
				const { tracks, offline } = placeTimeline({
					timeline,
					links: new Map(),
					canvasSize: { width: 1920, height: 1080 },
					createId: () => `id-${++id}`,
				});
				expectValid(tracks);
				expect(offline).toHaveLength(timeline.media.length);
				const placed = [tracks.main, ...tracks.overlay, ...tracks.audio].flatMap(({ elements }) => elements);
				expect(placed).toHaveLength(timeline.tracks.reduce((sum, { clips }) => sum + clips.length, 0));
			}
		});
	}
});
