import { framesToTicks, isDropFrameRate } from "../time";
import {
	createClip,
	createTrack,
	type ExchangeRate,
	type ExchangeTimeline,
} from "../types";

export const RATES: Array<{ label: string; rate: ExchangeRate }> = [
	{ label: "23.976", rate: { numerator: 24000, denominator: 1001 } },
	{ label: "25", rate: { numerator: 25, denominator: 1 } },
	{ label: "29.97 drop frame", rate: { numerator: 30000, denominator: 1001 } },
	{ label: "30", rate: { numerator: 30, denominator: 1 } },
	{ label: "60", rate: { numerator: 60, denominator: 1 } },
];

/** A timeline with a bit of everything, all on whole frames. */
export function sampleTimeline(rate: ExchangeRate): ExchangeTimeline {
	const f = (frames: number) => framesToTicks(frames, rate);
	const sound = { volumeDb: 0, muted: false };
	return {
		name: "Tom & Jerry <cut 2>",
		rate,
		dropFrame: isDropFrameRate(rate),
		size: { width: 1920, height: 1080 },
		startTimecode: 0,
		tracks: [
			createTrack({
				id: "main",
				kind: "video",
				name: "Main",
				clips: [
					createClip({ id: "a", name: "Opening", mediaId: "beach", start: 0, duration: f(100), sourceStart: f(24), audio: { volumeDb: -6, muted: false } }),
					createClip({ id: "b", name: "Harbour", mediaId: "harbour", start: f(100), duration: f(80), sourceStart: f(60), speed: 2, audio: sound }),
					createClip({ id: "c", name: "Silent", mediaId: "beach", start: f(200), duration: f(50), sourceStart: f(150), audio: null }),
					createClip({ id: "d", name: "Slow", mediaId: "harbour", start: f(250), duration: f(120), sourceStart: f(10), speed: 0.5, audio: { volumeDb: 3, muted: true } }),
				],
				transitions: [{ type: "fade", inOffset: 0, outOffset: f(20), fromId: "a", toId: "b" }],
			}),
			createTrack({
				id: "over",
				kind: "video",
				name: "Overlay",
				clips: [
					createClip({
						id: "e", name: "Logo", mediaId: "logo", start: f(30), duration: f(60), opacity: 0.5,
						transform: { x: 480, y: -270, scaleX: 0.25, scaleY: 0.25, rotation: 15 },
					}),
					createClip({ id: "f", name: "Off", mediaId: "beach", start: f(120), duration: f(30), enabled: false, sourceStart: f(5), audio: sound }),
				],
			}),
			createTrack({
				id: "titles",
				kind: "video",
				name: "Titles",
				clips: [
					createClip({
						id: "t", name: "Caption 1", start: f(10), duration: f(48),
						title: { text: "Hello & welcome\nto the harbour", fontFamily: "Arial", fontSize: 60, color: "#ff8800", bold: true, italic: false, align: "center" },
						transform: { x: 0, y: 300, scaleX: 1, scaleY: 1, rotation: 0 },
					}),
				],
			}),
			createTrack({
				id: "music",
				kind: "audio",
				name: "Music",
				clips: [
					createClip({ id: "m", name: "Song", mediaId: "song", start: f(15), duration: f(300), sourceStart: f(90), audio: { volumeDb: -12, muted: false } }),
				],
			}),
		],
		markers: [
			{ time: 0, duration: 0, name: "Start", color: "#22c55e" },
			{ time: f(110), duration: 0, name: "Harbour", note: "Check the grade", color: "#ef4444" },
		],
		media: [
			{ id: "beach", name: "beach day 01.mp4", kind: "video", path: "D:/Footage/Mia's trip/beach day 01.mp4", duration: f(500), rate, size: { width: 1920, height: 1080 }, audioChannels: 2, sampleRate: 48000 },
			{ id: "harbour", name: "häfen #2 50%.mov", kind: "video", path: "D:/Footage/häfen #2 50%.mov", duration: f(600), rate, size: { width: 3840, height: 2160 }, audioChannels: 2, sampleRate: 48000 },
			{ id: "logo", name: "logo.png", kind: "image", path: "/Users/mia/Art/logo.png", size: { width: 800, height: 600 } },
			{ id: "song", name: "song.wav", kind: "audio", path: "/Users/mia/Music/song.wav", duration: f(1000), audioChannels: 2, sampleRate: 48000 },
		],
	};
}

/** Clips with ids swapped for file names, so two timelines can be compared. */
export function comparable(timeline: ExchangeTimeline) {
	const names = new Map(timeline.media.map(({ id, name }) => [id, name]));
	return timeline.tracks.map(({ kind, enabled, muted, clips, transitions }) => ({
		kind,
		enabled,
		muted,
		clips: clips.map((clip) => ({
			media: clip.mediaId ? names.get(clip.mediaId) : undefined,
			title: clip.title?.text,
			start: clip.start,
			duration: clip.duration,
			sourceStart: clip.sourceStart,
			speed: clip.speed,
			enabled: clip.enabled,
			opacity: clip.opacity,
			transform: clip.transform,
			audio: clip.audio,
		})),
		transitions: transitions.map(({ type, inOffset, outOffset, fromId, toId }) => ({
			type,
			inOffset,
			outOffset,
			from: clips.findIndex(({ id }) => id === fromId),
			to: clips.findIndex(({ id }) => id === toId),
		})),
	}));
}
