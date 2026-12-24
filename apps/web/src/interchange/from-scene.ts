// The app's tracks to the neutral timeline. Pure: the caller passes in media
// facts and param defaults, so this runs without the editor.

import type { ParamValues } from "@/params";
import { footageLength, getSourceSpanAtClipTime } from "@/retime";
import type {
	Bookmark,
	OverlayTrack,
	RetimeConfig,
	SceneTracks,
	TimelineElement,
	TimelineTrack,
} from "@/timeline";
import { fileStem } from "./paths";
import { isDropFrameRate } from "./time";
import {
	clipEnd,
	createClip,
	createTrack,
	type ExchangeAudio,
	type ExchangeClip,
	type ExchangeMedia,
	type ExchangeRate,
	type ExchangeSize,
	type ExchangeTimeline,
	type ExchangeTitle,
	type ExchangeTrack,
	type ExchangeTransition,
} from "./types";
import { plural, wasWere, type Warnings } from "./warnings";

/** How far apart two clips may be and still count as touching. */
export const TOUCHING_TICKS = 6000;

/** A font size of 90 fills the frame's height. */
export const FONT_UNITS_PER_HEIGHT = 90;

const HEAVY_WEIGHTS = new Set(["600", "bold", "800", "900"]);

/** Settings that make it across; anything else that was changed is reported. */
const CARRIED = new Set([
	"transform.positionX",
	"transform.positionY",
	"transform.scaleX",
	"transform.scaleY",
	"transform.rotate",
	"opacity",
	"volume",
	"muted",
	"content",
	"fontFamily",
	"fontSize",
	"color",
	"textAlign",
	"fontWeight",
	"fontStyle",
]);

export type ElementDefaults = Partial<Record<TimelineElement["type"], ParamValues>>;

interface SceneContext {
	media: Map<string, ExchangeMedia>;
	canvasSize: ExchangeSize;
	defaults: ElementDefaults;
	warnings: Warnings;
	/** Added to every clip: other editors get no faders from us. */
	masterDb: number;
	anySolo: boolean;
}

/** A setting's value, or where its animation starts. */
function startValue({ element, key }: { element: TimelineElement; key: string }) {
	const channel = element.animations?.[key];
	const keys = channel && "keys" in channel && Array.isArray(channel.keys) ? channel.keys : [];
	const [first] = keys.toSorted((a, b) => a.time - b.time);
	return first ? first.value : element.params[key];
}

const numberParam = (element: TimelineElement, key: string, fallback: number) => {
	const value = startValue({ element, key });
	return typeof value === "number" && Number.isFinite(value) ? value : fallback;
};

const textParam = (element: TimelineElement, key: string) => {
	const value = startValue({ element, key });
	return typeof value === "string" ? value : undefined;
};

const readTransform = (element: TimelineElement) => ({
	x: numberParam(element, "transform.positionX", 0),
	y: numberParam(element, "transform.positionY", 0),
	scaleX: numberParam(element, "transform.scaleX", 1),
	scaleY: numberParam(element, "transform.scaleY", 1),
	rotation: numberParam(element, "transform.rotate", 0),
});

function readTitle({
	element,
	canvasSize,
}: {
	element: TimelineElement;
	canvasSize: ExchangeSize;
}): ExchangeTitle {
	const align = textParam(element, "textAlign");
	return {
		text: textParam(element, "content") ?? "",
		fontFamily: textParam(element, "fontFamily"),
		fontSize:
			Math.round(
				((numberParam(element, "fontSize", 15) * canvasSize.height) / FONT_UNITS_PER_HEIGHT) * 100,
			) / 100,
		color: textParam(element, "color"),
		bold: HEAVY_WEIGHTS.has(textParam(element, "fontWeight") ?? "normal"),
		italic: textParam(element, "fontStyle") === "italic",
		align: align === "left" || align === "right" ? align : "center",
	};
}

function reportLosses({
	element,
	context: { defaults, warnings },
}: {
	element: TimelineElement;
	context: SceneContext;
}): void {
	const animated = Object.values(element.animations ?? {}).some(
		(channel) => channel && (!("keys" in channel) || (Array.isArray(channel.keys) && channel.keys.length > 1)),
	);
	if (animated) {
		warnings.count({
			key: "keyframes",
			describe: ({ count }) =>
				`Animation on ${plural(count, "clip")} was left out; other editors get the starting values.`,
		});
	}
	const effects = "effects" in element ? (element.effects?.length ?? 0) : 0;
	for (let index = 0; index < effects; index++) {
		warnings.count({
			key: "effects",
			describe: ({ count }) =>
				`${plural(count, "effect")} ${wasWere(count)} left out: other editors can't read ${count === 1 ? "it" : "them"}.`,
		});
	}
	if ("masks" in element && element.masks?.length) {
		warnings.count({
			key: "masks",
			describe: ({ count }) => `Masks on ${plural(count, "clip")} were left out.`,
		});
	}
	const normal = defaults[element.type];
	if (!normal) return;
	const changed = Object.entries(element.params)
		.filter(([key, value]) => !CARRIED.has(key) && key in normal && normal[key] !== value)
		.map(([key]) => key);
	if (changed.some((key) => key.startsWith("audio."))) {
		warnings.count({
			key: "sound-settings",
			describe: ({ count }) =>
				`Sound settings such as EQ, fades and pan on ${plural(count, "clip")} were left out.`,
		});
	}
	if (changed.some((key) => key === "blendMode")) {
		warnings.count({
			key: "blend",
			describe: ({ count }) => `Blend modes on ${plural(count, "clip")} were left out.`,
		});
	}
	if (element.type === "text" && changed.length > 0) {
		warnings.count({
			key: "text-style",
			describe: ({ count }) =>
				`${plural(count, "title")} ${count === 1 ? "keeps its" : "keep their"} words, font, size and colour, but not every style setting.`,
		});
	}
}

function readAudio({
	element,
	track,
	context,
}: {
	element: TimelineElement;
	track: TimelineTrack;
	context: SceneContext;
}): ExchangeAudio {
	const fader = track.type === "audio" || track.type === "video" ? (track.volumeDb ?? 0) : 0;
	const volumeDb = numberParam(element, "volume", 0) + fader + context.masterDb;
	return {
		volumeDb: Math.round(Math.min(20, Math.max(-60, volumeDb)) * 1000) / 1000,
		muted: element.params.muted === true,
	};
}

/** Media the project no longer has still gets named, so it can be relinked. */
function mediaFor({
	element,
	mediaId,
	kind,
	context,
}: {
	element: TimelineElement;
	mediaId: string;
	kind: ExchangeMedia["kind"];
	context: SceneContext;
}): ExchangeMedia {
	const known = context.media.get(mediaId);
	if (known) return known;
	const missing: ExchangeMedia = {
		id: mediaId,
		name: element.name,
		kind,
		duration: kind === "image" ? undefined : element.sourceDuration,
	};
	context.media.set(mediaId, missing);
	return missing;
}

/** Other editors get one speed per clip, and count backwards clips from the start of the file. */
function readSpeed({
	element,
	retime,
	warnings,
}: {
	element: TimelineElement;
	retime: RetimeConfig;
	warnings: Warnings;
}): Pick<ExchangeClip, "speed"> & Partial<Pick<ExchangeClip, "sourceStart" | "reversed">> {
	const span = getSourceSpanAtClipTime({ clipTime: element.duration, retime });
	if (retime.curve) {
		warnings.count({
			key: "speed-ramps",
			describe: ({ count }) => `${plural(count, "speed ramp")} became one steady speed, with the same start and end.`,
		});
	}
	return {
		speed: retime.curve ? span / element.duration : retime.rate,
		...(retime.reverse && {
			reversed: true,
			sourceStart: Math.max(0, footageLength(element) - element.trimStart - Math.round(span)),
		}),
	};
}

function readElement({
	element,
	track,
	context,
}: {
	element: TimelineElement;
	track: TimelineTrack;
	context: SceneContext;
}): ExchangeClip | null {
	const { warnings, canvasSize } = context;
	const speed = "retime" in element && element.retime ? readSpeed({ element, retime: element.retime, warnings }) : { speed: 1 };
	const base = {
		id: element.id,
		name: element.name,
		start: element.startTime,
		duration: element.duration,
		enabled: !("hidden" in element && element.hidden),
	};
	const looks = {
		opacity: Math.min(1, Math.max(0, numberParam(element, "opacity", 1))),
		transform: readTransform(element),
	};
	switch (element.type) {
		case "video": {
			reportLosses({ element, context });
			const media = mediaFor({ element, mediaId: element.mediaId, kind: "video", context });
			const isSilent = element.isSourceAudioEnabled === false || media.audioChannels === 0;
			return createClip({
				...base,
				...looks,
				name: fileStem(element.name) || element.name,
				mediaId: element.mediaId,
				sourceStart: element.trimStart,
				...speed,
				audio: isSilent ? null : readAudio({ element, track, context }),
			});
		}
		case "image":
			reportLosses({ element, context });
			mediaFor({ element, mediaId: element.mediaId, kind: "image", context });
			return createClip({
				...base,
				...looks,
				name: fileStem(element.name) || element.name,
				mediaId: element.mediaId,
			});
		case "text":
			reportLosses({ element, context });
			return createClip({ ...base, ...looks, title: readTitle({ element, canvasSize }) });
		case "audio":
			if (element.sourceType === "library") {
				warnings.count({
					key: "library",
					describe: ({ count }) =>
						`${plural(count, "sound")} from the online library ${wasWere(count)} left out: there is no file to point to.`,
				});
				return null;
			}
			reportLosses({ element, context });
			mediaFor({ element, mediaId: element.mediaId, kind: "audio", context });
			return createClip({
				...base,
				name: fileStem(element.name) || element.name,
				mediaId: element.mediaId,
				sourceStart: element.trimStart,
				...speed,
				audio: readAudio({ element, track, context }),
			});
		case "sticker":
		case "graphic":
			warnings.count({
				key: "graphics",
				describe: ({ count }) =>
					`${plural(count, "sticker or shape", "stickers and shapes")} ${wasWere(count)} left out. Export ${count === 1 ? "it" : "them"} as a picture to use ${count === 1 ? "it" : "them"} elsewhere.`,
			});
			return null;
		case "effect":
			warnings.count({
				key: "effect-layers",
				describe: ({ count }) =>
					`${plural(count, "effect layer")} ${wasWere(count)} left out: other editors can't read ${count === 1 ? "it" : "them"}.`,
			});
			return null;
	}
}

/**
 * In the app an arriving clip's transition wins over the leaving clip's, and
 * starts at the cut with the old clip still playing underneath.
 */
function readTransitions({
	elements,
	clips,
}: {
	elements: TimelineElement[];
	clips: ExchangeClip[];
}): ExchangeTransition[] {
	const byId = new Map(elements.map((element) => [element.id, element]));
	return clips.flatMap((clip, index) => {
		const element = byId.get(clip.id);
		const touches = (a: ExchangeClip | undefined, b: ExchangeClip | undefined) =>
			a && b && Math.abs(b.start - clipEnd(a)) <= TOUCHING_TICKS;
		const previous = touches(clips[index - 1], clip) ? clips[index - 1] : undefined;
		const next = touches(clip, clips[index + 1]) ? clips[index + 1] : undefined;
		const found: ExchangeTransition[] = [];
		const { transitionIn, transitionOut } = element ?? {};
		if (transitionIn && transitionIn.duration > 0) {
			found.push({
				type: transitionIn.type,
				inOffset: 0,
				outOffset: Math.min(transitionIn.duration, clip.duration, previous?.duration ?? clip.duration),
				fromId: previous?.id,
				toId: clip.id,
			});
		}
		if (transitionOut && transitionOut.duration > 0 && !(next && byId.get(next.id)?.transitionIn)) {
			found.push({
				type: transitionOut.type,
				inOffset: Math.min(transitionOut.duration, clip.duration),
				outOffset: 0,
				fromId: clip.id,
				toId: next?.id,
			});
		}
		return found;
	});
}

function readTrack({
	track,
	context,
}: {
	track: OverlayTrack | SceneTracks["main"] | SceneTracks["audio"][number];
	context: SceneContext;
}): ExchangeTrack {
	const elements = (track.elements as TimelineElement[]).toSorted((a, b) => a.startTime - b.startTime);
	const clips = elements
		.map((element) => readElement({ element, track, context }))
		.filter((clip) => clip !== null);
	const hasSound = track.type === "audio" || track.type === "video";
	return createTrack({
		id: track.id,
		name: track.name,
		kind: track.type === "audio" ? "audio" : "video",
		enabled: track.type === "audio" || !track.hidden,
		muted: hasSound && (track.muted || (context.anySolo && !track.solo)),
		clips,
		transitions: track.type === "audio" ? [] : readTransitions({ elements, clips }),
	});
}

/** Ties sound that was split from its picture back to it. */
function linkSeparatedSound(tracks: ExchangeTrack[]): void {
	const pictures = tracks
		.filter(({ kind }) => kind === "video")
		.flatMap(({ clips }) => clips.filter(({ audio, mediaId }) => !audio && mediaId));
	const linked = new Set<ExchangeClip>();
	for (const track of tracks) {
		if (track.kind !== "audio") continue;
		for (const sound of track.clips) {
			const picture = pictures.find(
				(clip) =>
					!linked.has(clip) &&
					clip.mediaId === sound.mediaId &&
					clip.start === sound.start &&
					clip.duration === sound.duration,
			);
			if (!picture) continue;
			linked.add(picture);
			picture.linkId = picture.id;
			sound.linkId = picture.id;
		}
	}
}

function reportMixer({ tracks, warnings }: { tracks: SceneTracks; warnings: Warnings }): void {
	const sounding = [tracks.main, ...tracks.overlay.filter((track) => track.type === "video"), ...tracks.audio];
	if (tracks.main.masterVolumeDb || sounding.some(({ volumeDb }) => volumeDb)) {
		warnings.add("Track and master volumes were added to the volume of each clip.");
	}
	if (sounding.some(({ pan }) => pan)) warnings.add("Track panning was left out.");
}

export function fromSceneTracks({
	name,
	rate,
	dropFrame = isDropFrameRate(rate),
	canvasSize,
	tracks,
	bookmarks = [],
	media,
	defaults = {},
	warnings,
}: {
	name: string;
	rate: ExchangeRate;
	dropFrame?: boolean;
	canvasSize: ExchangeSize;
	tracks: SceneTracks;
	bookmarks?: Bookmark[];
	media: ExchangeMedia[];
	/** Default settings per element type, to tell which ones were changed. */
	defaults?: ElementDefaults;
	warnings: Warnings;
}): ExchangeTimeline {
	const context: SceneContext = {
		media: new Map(media.map((item) => [item.id, item])),
		canvasSize,
		defaults,
		warnings,
		masterDb: tracks.main.masterVolumeDb ?? 0,
		anySolo: [tracks.main, ...tracks.overlay, ...tracks.audio].some(
			(track) => "solo" in track && track.solo === true,
		),
	};
	reportMixer({ tracks, warnings });
	const all = [tracks.main, ...tracks.overlay.toReversed(), ...tracks.audio]
		.map((track) => readTrack({ track, context }))
		.filter((track, index) => index === 0 || track.clips.length > 0);
	linkSeparatedSound(all);
	const used = new Set(all.flatMap(({ clips }) => clips.map(({ mediaId }) => mediaId)));
	return {
		name,
		rate,
		dropFrame,
		size: canvasSize,
		startTimecode: 0,
		tracks: all,
		markers: bookmarks
			.map(({ time, note, color, duration }) => ({
				time,
				duration: duration ?? 0,
				name: note ?? "",
				color,
			}))
			.toSorted((a, b) => a.time - b.time),
		media: [...context.media.values()].filter(({ id }) => used.has(id)),
	};
}

