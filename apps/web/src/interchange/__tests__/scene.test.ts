import { describe, expect, test } from "bun:test";
import type { SceneTracks, TimelineElement } from "@/timeline";
import type { MediaTime } from "@/wasm";
import { exportTimeline, type ExportAsset } from "../export";
import { fromSceneTracks } from "../from-scene";
import { importTimeline, placeTimeline } from "../import";
import { framesToTicks, ticksPerFrame } from "../time";
import type { ExchangeFormat, ExchangeRate } from "../types";
import { Warnings } from "../warnings";
import { expectValid } from "./expect-valid";
import { RATES } from "./sample-timeline";

const CANVAS = { width: 1920, height: 1080 };
const DEFAULTS = {
	video: { "transform.positionX": 0, "transform.positionY": 0, "transform.scaleX": 1, "transform.scaleY": 1, "transform.rotate": 0, opacity: 1, blendMode: "normal", volume: 0, muted: false, "audio.fadeIn": 0 },
	text: { content: "Default text", fontFamily: "Arial", fontSize: 15, color: "#ffffff", textAlign: "center", fontWeight: "normal", fontStyle: "normal", letterSpacing: 0 },
	audio: { volume: 0, muted: false, "audio.fadeIn": 0 },
};

const ASSETS: ExportAsset[] = [
	{ id: "vid", name: "Clip One.mp4", type: "video", width: 1920, height: 1080, duration: 20, hasAudio: true },
	{ id: "mute", name: "timelapse.mov", type: "video", width: 3840, height: 2160, duration: 12, hasAudio: false },
	{ id: "pic", name: "logo.png", type: "image", width: 500, height: 500 },
	{ id: "song", name: "song.mp3", type: "audio", duration: 90 },
];

let nextId = 0;
const createId = () => `id-${++nextId}`;

/** A clip as the app stores it, on frames. */
function element(
	{ rate, start, length, trim = 0, speed = 1, source }: { rate: ExchangeRate; start: number; length: number; trim?: number; speed?: number; source?: number },
	rest: Record<string, unknown>,
) {
	const f = (frames: number) => framesToTicks(frames, rate) as MediaTime;
	const duration = f(length);
	const sourceDuration = source ? source * 120_000 : undefined;
	const { params, ...others } = rest;
	return {
		id: createId(),
		name: "Clip",
		startTime: f(start),
		duration,
		trimStart: f(trim),
		trimEnd: sourceDuration ? sourceDuration - f(trim) - Math.round(duration * speed) : 0,
		sourceDuration,
		...(speed !== 1 && { retime: { rate: speed, maintainPitch: true } }),
		...others,
		params: params ?? {},
	} as unknown as TimelineElement;
}

function scene(rate: ExchangeRate): SceneTracks {
	const f = (frames: number) => framesToTicks(frames, rate) as MediaTime;
	return {
		main: {
			id: "main", name: "Main Track", type: "video", muted: false, hidden: false,
			elements: [
				element({ rate, start: 0, length: 90, trim: 10, source: 20 }, { type: "video", mediaId: "vid", params: { volume: -4 } }),
				element({ rate, start: 90, length: 60, trim: 30, source: 12 }, { type: "video", mediaId: "mute", transitionIn: { type: "fade", duration: f(16) } }),
				element({ rate, start: 180, length: 40, trim: 0, speed: 2, source: 20 }, { type: "video", mediaId: "vid", params: { muted: true } }),
			],
		},
		overlay: [
			{
				id: "text", name: "Text track", type: "text", hidden: false,
				elements: [element({ rate, start: 5, length: 50 }, { type: "text", name: "Caption 1", params: { content: "Hello\nthere", fontSize: 5, color: "#ffee00", fontWeight: "bold", "transform.positionY": 400 } })],
			},
			{
				id: "pip", name: "Video track", type: "video", muted: false, hidden: false,
				elements: [element({ rate, start: 20, length: 70 }, { type: "image", mediaId: "pic", params: { "transform.positionX": 500, "transform.positionY": -200, "transform.scaleX": 0.4, "transform.scaleY": 0.4, opacity: 0.8, "transform.rotate": -30 } })],
			},
		],
		audio: [
			{
				id: "a1", name: "Music", type: "audio", muted: false,
				elements: [element({ rate, start: 0, length: 200, trim: 48, source: 90 }, { type: "audio", sourceType: "upload", mediaId: "song", params: { volume: -10 } })],
			},
		],
	} as unknown as SceneTracks;
}

async function roundTrip({ format, tracks, rate }: { format: ExchangeFormat; tracks: SceneTracks; rate: ExchangeRate }) {
	const exported = exportTimeline({
		format,
		project: { metadata: { name: "My film" }, settings: { fps: rate, canvasSize: CANVAS } },
		tracks,
		mediaAssets: ASSETS,
		options: { bookmarks: [{ time: 0 as MediaTime, note: "Start" }], defaults: DEFAULTS, mediaFolder: "C:\\Films\\" },
	});
	const imported = await importTimeline({ files: [new File([exported.text], exported.filename)] });
	const links = new Map(
		imported.timeline.media.map((media) => {
			const asset = ASSETS.find(({ name }) => name === media.name);
			if (!asset) throw new Error(`Unexpected media ${media.name}`);
			return [media.id, { id: asset.id, kind: asset.type, name: asset.name, duration: asset.duration && asset.duration * 120_000 }] as const;
		}),
	);
	const placed = placeTimeline({ timeline: imported.timeline, links, canvasSize: CANVAS, defaults: DEFAULTS, createId });
	return { exported, imported, placed };
}

for (const format of ["otio", "fcp7xml", "fcpxml"] as const) {
	describe(`the app's own tracks through ${format}`, () => {
		for (const { label, rate } of RATES) {
			test(label, async () => {
				const before = scene(rate);
				const { exported, imported, placed } = await roundTrip({ format, tracks: before, rate });
				const frame = ticksPerFrame(rate) + 1;
				expect(exported.warnings).toEqual([]);
				expect(imported.warnings).toEqual([]);
				expect(placed.warnings).toEqual([]);
				expect(placed.offline).toEqual([]);
				expectValid(placed.tracks);
				expect(placed.tracks.overlay.map(({ type }) => type)).toEqual(["text", "video"]);
				expect(placed.tracks.audio).toHaveLength(1);
				const pairs = [
					[before.main, placed.tracks.main],
					...before.overlay.map((track, index) => [track, placed.tracks.overlay[index]]),
					[before.audio[0], placed.tracks.audio[0]],
				];
				for (const [want, got] of pairs) {
					expect(got.elements.map(({ type }) => type)).toEqual(want.elements.map(({ type }) => type));
					for (const [index, item] of (want.elements as TimelineElement[]).entries()) {
						const other = got.elements[index] as TimelineElement;
						expect(Math.abs(other.startTime - item.startTime)).toBeLessThanOrEqual(frame);
						expect(Math.abs(other.duration - item.duration)).toBeLessThanOrEqual(frame);
						expect(Math.abs(other.trimStart - item.trimStart)).toBeLessThanOrEqual(frame * 2);
						expect("mediaId" in other && other.mediaId).toBe("mediaId" in item && item.mediaId);
						for (const [key, value] of Object.entries(item.params)) {
							if (typeof value === "number") expect(other.params[key] as number).toBeCloseTo(value, 1);
							else expect(other.params[key]).toEqual(value);
						}
						expect(other.transitionIn?.type).toBe(item.transitionIn?.type);
						expect(Math.abs((other.transitionIn?.duration ?? 0) - (item.transitionIn?.duration ?? 0))).toBeLessThanOrEqual(frame);
					}
				}
				const [, silent, fast] = placed.tracks.main.elements;
				expect(silent.type === "video" && silent.isSourceAudioEnabled).toBe(false);
				expect(fast.type === "video" && fast.retime).toEqual({ rate: 2, maintainPitch: true });
				expect(placed.bookmarks).toMatchObject([{ time: 0, note: "Start" }]);
			});
		}
	});
}

describe("what an export leaves out is said in plain words", () => {
	const rate = RATES[3].rate;
	test("effects, masks, animation, stickers, library sounds, mixer", () => {
		const tracks = scene(rate);
		const [first] = tracks.main.elements;
		Object.assign(first, {
			effects: [{ id: "1" }, { id: "2" }],
			masks: [{ id: "m" }],
			animations: { opacity: { keys: [{ time: 60, value: 1 }, { time: 0, value: 0.25 }] } },
		});
		Object.assign(first.params, { blendMode: "screen", "audio.fadeIn": 2 });
		tracks.audio[0].volumeDb = -3;
		tracks.audio[0].pan = 20;
		tracks.audio[0].elements.push(
			element({ rate, start: 300, length: 10 }, { type: "audio", sourceType: "library", sourceUrl: "https://example.com/a.mp3" }) as never,
		);
		tracks.overlay.push(
			{ id: "g", name: "", type: "graphic", hidden: false, elements: [element({ rate, start: 0, length: 9 }, { type: "sticker", stickerId: "x" })] } as never,
			{ id: "e", name: "", type: "effect", hidden: false, elements: [element({ rate, start: 0, length: 9 }, { type: "effect", effectType: "blur" })] } as never,
		);
		const warnings = new Warnings();
		const timeline = fromSceneTracks({ name: "x", rate, canvasSize: CANVAS, tracks, media: [], defaults: DEFAULTS, warnings });
		expect(warnings.list()).toEqual([
			"Track and master volumes were added to the volume of each clip.",
			"Track panning was left out.",
			"Animation on 1 clip was left out; other editors get the starting values.",
			"2 effects were left out: other editors can't read them.",
			"Masks on 1 clip were left out.",
			"Sound settings such as EQ, fades and pan on 1 clip were left out.",
			"Blend modes on 1 clip were left out.",
			"1 effect layer was left out: other editors can't read it.",
			"1 sticker or shape was left out. Export it as a picture to use it elsewhere.",
			"1 sound from the online library was left out: there is no file to point to.",
		]);
		expect(timeline.tracks[0].clips[0].opacity).toBe(0.25);
		expect(timeline.tracks.at(-1)?.clips[0].audio?.volumeDb).toBe(-13);
	});

	test("a solo track silences the others that make sound", () => {
		const tracks = scene(rate);
		tracks.audio[0].solo = true;
		const timeline = fromSceneTracks({ name: "x", rate, canvasSize: CANVAS, tracks, media: [], warnings: new Warnings() });
		expect(timeline.tracks.map(({ muted }) => muted)).toEqual([true, true, false, false]);
	});

	test("a transition with no spare footage is shortened or left out", () => {
		const tracks = scene(rate);
		const [first, second] = tracks.main.elements;
		// Both clips are used from their first frame to their last.
		Object.assign(first, { trimStart: 17 * 120_000, trimEnd: 0 });
		Object.assign(second, { trimStart: 0 });
		const { warnings } = exportTimeline({
			format: "fcp7xml",
			project: { metadata: { name: "x" }, settings: { fps: rate, canvasSize: CANVAS } },
			tracks,
			mediaAssets: ASSETS,
		});
		expect(warnings.join()).toContain("1 transition was left out: the clips have no spare frames under it");
	});
});

describe("building tracks from other editors' timelines", () => {
	const rate = { numerator: 25, denominator: 1 };
	const base = { rate, dropFrame: false, name: "x", startTimecode: 0, markers: [] };
	const media = [{ id: "m", name: "a.mov", kind: "video" as const }];
	const clip = (id: string, start: number, duration: number, rest = {}) => ({
		id, name: id, start: start * 4800, duration: duration * 4800, sourceStart: 0, speed: 1, enabled: true, opacity: 1,
		transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }, audio: null, ...rest,
	});
	const track = (kind: "video" | "audio", clips: ReturnType<typeof clip>[]) => ({
		id: "t", name: "", kind, enabled: true, muted: false, clips, transitions: [],
	});
	const place = (tracks: ReturnType<typeof track>[], links = new Map()) =>
		placeTimeline({ timeline: { ...base, tracks, media }, links, canvasSize: CANVAS, createId });

	test("overlapping clips move to extra tracks", () => {
		const { tracks } = place([
			track("video", [clip("a", 0, 10, { mediaId: "m" }), clip("b", 5, 10, { mediaId: "m" })]),
			track("audio", [clip("c", 0, 10, { mediaId: "m" }), clip("d", 3, 4, { mediaId: "m" }), clip("e", 12, 4, { mediaId: "m" })]),
		]);
		expectValid(tracks);
		expect(tracks.main.elements).toHaveLength(1);
		expect(tracks.overlay).toHaveLength(1);
		expect(tracks.audio.map(({ elements }) => elements.length)).toEqual([2, 1]);
	});

	test("titles between clips get their own track, above the picture", () => {
		const { tracks } = place([
			track("video", [clip("a", 0, 10, { mediaId: "m" }), clip("t", 10, 5, { title: { text: "Hi" } }), clip("b", 15, 5, { mediaId: "m" })]),
		]);
		expect(tracks.main.elements).toHaveLength(2);
		expect(tracks.overlay.map(({ type }) => type)).toEqual(["text"]);
	});

	test("a title underneath a picture stays underneath", () => {
		const { tracks } = place([
			track("video", [clip("t", 0, 10, { title: { text: "Hi" } })]),
			track("video", [clip("a", 0, 10, { mediaId: "m" })]),
		]);
		expect(tracks.main.elements).toHaveLength(0);
		expect(tracks.overlay.map(({ type }) => type)).toEqual(["video", "text"]);
	});

	test("missing files become placeholders with the right timing", () => {
		const { tracks, offline } = place([
			track("video", [clip("a", 0, 10, { mediaId: "m", sourceStart: 9600 }), clip("b", 20, 10, { mediaId: "m" })]),
		]);
		expect(offline).toHaveLength(1);
		const [first, second] = tracks.main.elements;
		expect(first.mediaId).toBe(offline[0].placeholderId);
		expect(second.mediaId).toBe(first.mediaId);
		expect([first.startTime, first.duration, first.trimStart, second.startTime]).toEqual([0, 48000, 9600, 96000] as MediaTime[]);
		expectValid(tracks);
	});

	test("speeds past the app's limits are capped, out loud", () => {
		const { tracks, warnings } = place([track("video", [clip("a", 0, 10, { mediaId: "m", speed: 32 })])]);
		expect(tracks.main.elements[0]).toMatchObject({ retime: { rate: 20 } });
		expect(warnings.join()).toContain("speed outside 1% to 2000%");
	});

	test("clips that play backwards stay backwards, from the same part of the file", () => {
		const { tracks } = place([
			track("video", [clip("a", 0, 10, { mediaId: "m", sourceStart: 9600, speed: 2, reversed: true })]),
		]);
		const [element] = tracks.main.elements;
		expect(element).toMatchObject({ retime: { rate: 2, reverse: true }, trimEnd: 9600 });
		expectValid(tracks);
	});

	test("an EDL's source timecode is turned into a place in the file", () => {
		const hour = 120_000 * 3600;
		const tracks = [track("video", [clip("a", 0, 10, { mediaId: "m", sourceStart: hour + 240_000 })])];
		const links = new Map([["m", { id: "asset", kind: "video" as const, name: "a.mov", duration: 120_000 * 30 }]]);
		const { tracks: built, warnings } = place(tracks, links);
		expect(built.main.elements[0].trimStart).toBe(240_000 as MediaTime);
		expect(warnings.join()).toContain("what timecode 1 source file starts at");
	});
});
