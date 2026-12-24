// The neutral timeline every converter reads and writes. Times are ticks
// (TICKS_PER_SECOND), the same unit the project uses, and always count from
// zero: a timeline's or a file's own start timecode is kept separately.

export const TICKS_PER_SECOND = 120_000;

/** How slowly a frozen frame plays: the slowest speed the app has. */
export const FREEZE_SPEED = 0.01;

export interface ExchangeRate {
	numerator: number;
	denominator: number;
}

export interface ExchangeSize {
	width: number;
	height: number;
}

export type ExchangeMediaKind = "video" | "audio" | "image";

export interface ExchangeMedia {
	id: string;
	name: string;
	kind: ExchangeMediaKind;
	/** Where the other editor found the file. Shown and matched, never opened. */
	path?: string;
	duration?: number;
	/** The file's own start timecode. Undefined when the format doesn't say. */
	timecodeStart?: number;
	reel?: string;
	rate?: ExchangeRate;
	size?: ExchangeSize;
	audioChannels?: number;
	sampleRate?: number;
}

export interface ExchangeTransform {
	/** Pixels from the middle of the frame, y pointing down. */
	x: number;
	y: number;
	/** 1 means the picture just fits inside the frame. */
	scaleX: number;
	scaleY: number;
	/** Degrees, clockwise. */
	rotation: number;
}

export interface ExchangeTitle {
	text: string;
	fontFamily?: string;
	/** Pixels at the timeline's own frame size. */
	fontSize?: number;
	color?: string;
	bold?: boolean;
	italic?: boolean;
	align?: "left" | "center" | "right";
}

export interface ExchangeAudio {
	volumeDb: number;
	muted: boolean;
}

export interface ExchangeClip {
	id: string;
	name: string;
	/** Exactly one of these two is set. */
	mediaId?: string;
	title?: ExchangeTitle;
	start: number;
	duration: number;
	/** First source moment used, counted from the beginning of the file. */
	sourceStart: number;
	/** 2 plays twice as fast, so `duration * speed` of source is used. */
	speed: number;
	reversed?: boolean;
	enabled: boolean;
	opacity: number;
	transform: ExchangeTransform;
	/** The clip's sound. On a video track, null means the picture is silent. */
	audio: ExchangeAudio | null;
	/** Clips sharing a link id belong together (picture and its sound). */
	linkId?: string;
}

export interface ExchangeTransition {
	/** One of the app's transition types. */
	type: string;
	/** How far the transition reaches before and after the cut. */
	inOffset: number;
	outOffset: number;
	/** No `fromId`: the clip fades in on its own. No `toId`: it fades out. */
	fromId?: string;
	toId?: string;
}

export interface ExchangeTrack {
	id: string;
	name: string;
	kind: "video" | "audio";
	/** False when the whole track is hidden. */
	enabled: boolean;
	muted: boolean;
	/** In time order. Gaps are the spaces between clips. */
	clips: ExchangeClip[];
	transitions: ExchangeTransition[];
}

export interface ExchangeMarker {
	time: number;
	duration: number;
	name: string;
	note?: string;
	color?: string;
}

export interface ExchangeTimeline {
	name: string;
	rate: ExchangeRate;
	dropFrame: boolean;
	size?: ExchangeSize;
	startTimecode: number;
	/** Video tracks from the bottom layer up, then audio tracks from the top down. */
	tracks: ExchangeTrack[];
	markers: ExchangeMarker[];
	media: ExchangeMedia[];
}

export type ExchangeFormat =
	| "otio"
	| "fcp7xml"
	| "fcpxml"
	| "edl"
	| "srt"
	| "vtt"
	| "chapters";

export type ImportFormat = Exclude<ExchangeFormat, "chapters">;

/** A problem worth stopping for, worded for the person using the app. */
export class ExchangeError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ExchangeError";
	}
}

export const IDENTITY_TRANSFORM: ExchangeTransform = {
	x: 0,
	y: 0,
	scaleX: 1,
	scaleY: 1,
	rotation: 0,
};

export function createClip(
	clip: Pick<ExchangeClip, "id" | "name" | "start" | "duration"> &
		Partial<ExchangeClip>,
): ExchangeClip {
	return {
		sourceStart: 0,
		speed: 1,
		enabled: true,
		opacity: 1,
		transform: IDENTITY_TRANSFORM,
		audio: null,
		...clip,
	};
}

export function createTrack(
	track: Pick<ExchangeTrack, "id" | "kind"> & Partial<ExchangeTrack>,
): ExchangeTrack {
	return {
		name: "",
		enabled: true,
		muted: false,
		clips: [],
		transitions: [],
		...track,
	};
}

export const clipEnd = (clip: Pick<ExchangeClip, "start" | "duration">) =>
	clip.start + clip.duration;

export function timelineDuration(
	timeline: Pick<ExchangeTimeline, "tracks">,
): number {
	let end = 0;
	for (const track of timeline.tracks) {
		for (const clip of track.clips) end = Math.max(end, clipEnd(clip));
	}
	return end;
}

export function hasTransform({ x, y, scaleX, scaleY, rotation }: ExchangeTransform) {
	return x !== 0 || y !== 0 || scaleX !== 1 || scaleY !== 1 || rotation !== 0;
}
