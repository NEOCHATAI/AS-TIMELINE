// Works out, from the timeline alone, which clips are heard and how. Preview,
// export and the analysis tools all start from this plan.

import {
	hasExpression,
	isPathAnimated,
	resolveAnimationPathValueAtTime,
} from "@/animation";
import { mediaSupportsAudio } from "@/media/media-utils";
import type { MediaAsset } from "@/media/types";
import {
	footageLength,
	getEffectiveRateAt,
	getEffectiveRateAtSeconds,
	getSourceSecondsAtClipSeconds,
	shouldMaintainPitch,
} from "@/retime";
import type { SceneTracks, TimelineElement, TimelineTrack } from "@/timeline";
import {
	type AudioCapableElement,
	dBToLinear,
	getElementVolume,
	hasAnimatedVolume,
	isElementMuted,
	resolveEffectiveAudioGain,
} from "@/timeline/audio-state";
import { canTrackHaveAudio } from "@/timeline";
import { doesElementHaveEnabledAudio } from "@/timeline/audio-separation";
import { canElementHaveAudio, hasMediaId } from "@/timeline/element-utils";
import { linkTrackTransitions } from "@/transitions/resolve";
import { TICKS_PER_SECOND } from "@/wasm";
import type { ClipSound } from "../clip-processor";
import type { ClipTiming } from "../clip-stream";
import { type ClipEdges, type EdgeClip, planEdges, rampsGain } from "../edges";
import {
	audioFxParams,
	type AudioFxSettings,
	isAudioFxKey,
	readAudioFx,
	readerForParams,
} from "../params";
import { getMasterVolumeDb, getTrackAudio, isTrackAudible } from "../track-audio";
import type { AudioFile } from "./file-source";

export interface ClipPlan {
	id: string;
	trackId: string;
	/** Changes whenever anything that affects this clip's sound does. */
	key: string;
	file: AudioFile;
	timing: ClipTiming;
	sound: ClipSound;
}

export interface TrackPlan {
	id: string;
	volumeDb: number;
	/** -1 to 1. */
	pan: number;
}

export interface MixPlan {
	clips: ClipPlan[];
	tracks: TrackPlan[];
	masterVolumeDb: number;
}

const seconds = (ticks: number) => ticks / TICKS_PER_SECOND;

export function orderedTracks(tracks: SceneTracks): TimelineTrack[] {
	return [...tracks.overlay, tracks.main, ...tracks.audio];
}

export function buildMixPlan({
	tracks,
	mediaAssets,
	within = [],
}: {
	tracks: SceneTracks;
	mediaAssets: MediaAsset[];
	/** For the timeline inside a clip: the timelines around it, and its own. */
	within?: readonly string[];
}): MixPlan {
	const media = new Map(mediaAssets.map((asset) => [asset.id, asset]));
	const all = orderedTracks(tracks).filter(canTrackHaveAudio);
	const hasSolo = all.some((track) => getTrackAudio(track).solo);
	const audible = all.filter((track) => isTrackAudible({ track, hasSolo }));
	return {
		clips: audible.flatMap((track) => planTrack({ track, media, within })),
		tracks: all.map((track) => {
			const { volumeDb, pan } = getTrackAudio(track);
			return { id: track.id, volumeDb, pan: pan / 100 };
		}),
		masterVolumeDb: getMasterVolumeDb(tracks),
	};
}

/** The clip, if it has sound of its own that isn't muted. */
export function audibleElement({
	element,
	media,
}: {
	element: TimelineElement;
	media: ReadonlyMap<string, MediaAsset>;
}): AudioCapableElement | null {
	if (!canElementHaveAudio(element) || element.duration <= 0) return null;
	if (isElementMuted({ element })) return null;
	const asset = hasMediaId(element) ? (media.get(element.mediaId) ?? null) : null;
	if (hasMediaId(element) && !asset) return null;
	if (element.type === "video" && !(asset && mediaSupportsAudio({ media: asset }))) return null;
	return doesElementHaveEnabledAudio({ element, mediaAsset: asset }) ? element : null;
}

function planTrack({
	track,
	media,
	within,
}: {
	track: TimelineTrack;
	media: ReadonlyMap<string, MediaAsset>;
	within: readonly string[];
}): ClipPlan[] {
	const elements = track.elements as TimelineElement[];
	const transitions = linkTrackTransitions(
		elements.filter(
			(element) => element.type !== "audio" && !("hidden" in element && element.hidden),
		),
	);
	const edges = planEdges(
		elements.map((element): EdgeClip => {
			const isAudible = audibleElement({ element, media }) !== null;
			const retime = "retime" in element ? element.retime : undefined;
			const duration = seconds(element.duration);
			const fx = readAudioFx(readerForParams(isAudible ? element.params : {}));
			const out = transitions.get(element.id)?.out;
			return {
				id: element.id,
				start: seconds(element.startTime),
				duration,
				isAudible,
				headroom: seconds(element.trimStart) / getEffectiveRateAt({ clipTime: 0, retime }),
				tailroom:
					Math.max(0, seconds(element.trimEnd)) / getEffectiveRateAtSeconds({ clipSeconds: duration, retime }),
				fadeIn: fx.fadeIn,
				fadeInCurve: fx.fadeInCurve,
				fadeOut: fx.fadeOut,
				fadeOutCurve: fx.fadeOutCurve,
				transitionAfter: out?.paired ? seconds(out.duration) : undefined,
			};
		}),
	);
	return elements.flatMap((candidate) => {
		const element = audibleElement({ element: candidate, media });
		const edge = edges.get(candidate.id);
		const file = element && fileFor({ element, media, within });
		return element && edge && file
			? [planClip({ element, trackId: track.id, edge, file })]
			: [];
	});
}

const mixIds = new Map<string, number>();

/** Changes when the mix would sound different. */
function mixId({ clips, tracks, masterVolumeDb }: MixPlan): number {
	const content = JSON.stringify([clips.map(({ key }) => key), tracks, masterVolumeDb]);
	const id = mixIds.get(content) ?? mixIds.size;
	mixIds.set(content, id);
	return id;
}

const fileIds = new WeakMap<Blob, number>();
let nextFileId = 0;

/** Changes when a clip's media is replaced, even under the same id. */
function fileId(file: Blob): number {
	const existing = fileIds.get(file);
	if (existing !== undefined) return existing;
	fileIds.set(file, nextFileId);
	return nextFileId++;
}

function fileFor({
	element,
	media,
	within,
}: {
	element: AudioCapableElement;
	media: ReadonlyMap<string, MediaAsset>;
	within: readonly string[];
}): AudioFile | null {
	if (hasMediaId(element)) {
		const asset = media.get(element.mediaId);
		if (!asset) return null;
		if (asset.nested) {
			const { sceneId, tracks } = asset.nested;
			if (within.includes(sceneId)) return null;
			const mix = buildMixPlan({ tracks, mediaAssets: [...media.values()], within: [...within, sceneId] });
			const load = () => Promise.reject(new Error("A timeline has no file"));
			return { key: `timeline:${sceneId}:${mixId(mix)}`, mix, load };
		}
		return { key: `media:${asset.id}:${fileId(asset.file)}`, load: async () => asset.file };
	}
	if (element.type !== "audio" || element.sourceType !== "library") return null;
	const { sourceUrl, buffer } = element;
	return {
		key: `library:${sourceUrl}`,
		buffer,
		load: async () => {
			const response = await fetch(sourceUrl);
			if (!response.ok) throw new Error(`Library audio fetch failed: ${response.status}`);
			return response.blob();
		},
	};
}

export function planClip({
	element,
	trackId,
	edge,
	file,
}: {
	element: AudioCapableElement;
	trackId: string;
	edge: ClipEdges;
	file: AudioFile;
}): ClipPlan {
	const clipStart = seconds(element.startTime);
	const duration = seconds(element.duration);
	const { retime, animations, params } = element;
	const animated = audioFxParams
		.map((param) => param.key)
		.filter((key) => isPathAnimated({ animations, propertyPath: key }));
	const timing: ClipTiming = {
		start: clipStart - edge.head,
		end: clipStart + duration + edge.tail,
		clipStart,
		sourceTimeAt: buildSourceTime({ element, duration }),
		pitchRatio: pitchRatioFor({ element }),
	};
	return {
		id: element.id,
		trackId,
		key: JSON.stringify([
			trackId,
			file.key,
			timing.start,
			timing.end,
			clipStart,
			element.trimStart,
			retime?.reverse ? footageLength(element) : null,
			retime ?? null,
			edge.ramps,
			getElementVolume({ element }),
			Object.entries(params).filter(([key]) => isAudioFxKey(key)),
			animations?.volume ?? null,
			animated.map((key) => [key, animations?.[key]]),
		]),
		file: retime?.reverse ? { ...file, backwardsFrom: seconds(footageLength(element)) } : file,
		timing,
		sound: buildSound({ element, edge, animated }),
	};
}

/** Extends the clip's own timing in a straight line into its trimmed handles. */
function buildSourceTime({
	element: { trimStart, retime },
	duration,
}: {
	element: AudioCapableElement;
	duration: number;
}): (clipTime: number) => number {
	const start = seconds(trimStart);
	return (clipTime) => {
		const inside = Math.min(Math.max(clipTime, 0), duration);
		const beyond = clipTime - inside;
		return (
			start +
			getSourceSecondsAtClipSeconds({ clipSeconds: inside, retime }) +
			(beyond === 0 ? 0 : beyond * getEffectiveRateAtSeconds({ clipSeconds: inside, retime }))
		);
	};
}

function pitchRatioFor({ element }: { element: AudioCapableElement }): number | null {
	const rate = element.retime?.rate ?? 1;
	const { pitch } = readAudioFx(readerForParams(element.params));
	const keepsPitch =
		(rate !== 1 || element.retime?.curve !== undefined) &&
		shouldMaintainPitch({ rate, maintainPitch: element.retime?.maintainPitch });
	if (pitch === 0 && !keepsPitch) return null;
	return 2 ** (pitch / 12) * (keepsPitch ? 1 : rate);
}

function buildSound({
	element,
	edge,
	animated,
}: {
	element: AudioCapableElement;
	edge: ClipEdges;
	animated: string[];
}): ClipSound {
	const { animations, params } = element;
	const readStatic = readerForParams(params);
	const readAt = (clipTime: number) => (key: string) => {
		const fallbackValue = readStatic(key);
		return animated.includes(key)
			? resolveAnimationPathValueAtTime({
					animations,
					propertyPath: key,
					localTime: Math.max(0, Math.round(clipTime * TICKS_PER_SECOND)),
					fallbackValue,
				})
			: fallbackValue;
	};
	const settled = readAudioFx(readStatic);
	const hasRamps = edge.ramps.length > 0;
	const steadyGain = dBToLinear(getElementVolume({ element }));
	const volumeAt = hasAnimatedVolume({ element })
		? (clipTime: number) => resolveEffectiveAudioGain({ element, localTime: Math.max(0, clipTime) })
		: () => steadyGain;
	return {
		isStatic: animated.length === 0,
		peak: animated.length === 0 ? settled : peakSettings({ element, animated }),
		fxAt: animated.length === 0 ? () => settled : (clipTime) => readAudioFx(readAt(clipTime)),
		gainAt: hasRamps
			? (clipTime) => volumeAt(clipTime) * rampsGain(edge.ramps, clipTime)
			: volumeAt,
	};
}

/** How many moments of a clip are tried to find how far a formula goes. */
const FORMULA_SAMPLES = 120;

/** Each animated setting at its keyframe, or its formula at the moment, furthest from the default. */
function peakSettings({
	element: { animations, params, duration },
	animated,
}: {
	element: AudioCapableElement;
	animated: string[];
}): AudioFxSettings {
	const readStatic = readerForParams(params);
	return readAudioFx((key) => {
		const data = animated.includes(key) ? animations?.[key] : undefined;
		if (!data || !("keys" in data) || !Array.isArray(data.keys)) return readStatic(key);
		const fallback = audioFxParams.find((param) => param.key === key)?.default;
		if (typeof fallback !== "number") return readStatic(key);
		const values = hasExpression(data)
			? Array.from({ length: FORMULA_SAMPLES + 1 }, (_, index) =>
					Number(
						resolveAnimationPathValueAtTime({
							animations,
							propertyPath: key,
							localTime: Math.round((duration * index) / FORMULA_SAMPLES),
							fallbackValue: readStatic(key),
						}),
					),
				)
			: data.keys.map(({ value }) => Number(value));
		return values.reduce((peak, value) => (Math.abs(value - fallback) > Math.abs(peak - fallback) ? value : peak), fallback);
	});
}
