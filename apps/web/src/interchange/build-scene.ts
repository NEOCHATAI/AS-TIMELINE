// The neutral timeline to the app's tracks. Pure, like from-scene.ts.

import type { ParamValues } from "@/params";
import { MAX_RETIME_RATE, MIN_RETIME_RATE } from "@/retime/rate";
import type {
	AudioElement,
	AudioTrack,
	Bookmark,
	ImageElement,
	OverlayTrack,
	SceneTracks,
	TextElement,
	VideoElement,
	VideoTrack,
} from "@/timeline";
import type { ElementTransition } from "@/transitions/types";
import type { MediaTime } from "@/wasm";
import { FONT_UNITS_PER_HEIGHT, TOUCHING_TICKS, type ElementDefaults } from "./from-scene";
import { layerClips } from "./normalize";
import { ticksPerFrame } from "./time";
import {
	clipEnd,
	type ExchangeClip,
	type ExchangeMedia,
	type ExchangeMediaKind,
	type ExchangeSize,
	type ExchangeTimeline,
	type ExchangeTrack,
} from "./types";
import { plural, wasWere, type Warnings } from "./warnings";

const MIN_SPEED = MIN_RETIME_RATE;
const MAX_SPEED = MAX_RETIME_RATE;
const MIN_SCALE = 0.01;

/** The project media a timeline's file turned out to be. */
export interface LinkedMedia {
	id: string;
	kind: ExchangeMediaKind;
	name: string;
	/** Ticks. */
	duration?: number;
}

export interface OfflineMedia extends ExchangeMedia {
	/** What the placeholder clips call this file until it is found. */
	placeholderId: string;
}

export interface BuiltScene {
	tracks: SceneTracks;
	bookmarks: Bookmark[];
	/** Files that weren't found. Their clips are placeholders. */
	offline: OfflineMedia[];
}

interface BuildContext {
	links: Map<string, LinkedMedia>;
	defaults: ElementDefaults;
	createId: () => string;
	warnings: Warnings;
	frame: number;
	/** Canvas pixels per timeline pixel. */
	pixelScale: number;
	titleHeight: number;
}

const time = (ticks: number) => Math.round(ticks) as MediaTime;

const visualParams = (clip: ExchangeClip, { pixelScale }: BuildContext): ParamValues => ({
	"transform.positionX": Math.round(clip.transform.x * pixelScale * 100) / 100,
	"transform.positionY": Math.round(clip.transform.y * pixelScale * 100) / 100,
	"transform.scaleX": Math.max(MIN_SCALE, Math.abs(clip.transform.scaleX)),
	"transform.scaleY": Math.max(MIN_SCALE, Math.abs(clip.transform.scaleY)),
	"transform.rotate": clip.transform.rotation,
	opacity: clip.opacity,
});

const audioParams = ({ audio, enabled }: ExchangeClip, isAudioTrack: boolean): ParamValues => ({
	volume: Math.min(20, Math.max(-60, audio?.volumeDb ?? 0)),
	muted: (audio?.muted ?? false) || (isAudioTrack && !enabled),
});

/** Which part of the file plays, keeping trims and length in agreement. */
function sourceTimes({
	clip,
	link,
	context,
}: {
	clip: ExchangeClip;
	link: LinkedMedia;
	context: BuildContext;
}) {
	const { warnings, frame } = context;
	const rate = Math.min(MAX_SPEED, Math.max(MIN_SPEED, clip.speed));
	if (Math.abs(rate - clip.speed) > 1e-6) {
		warnings.count({
			key: "speed-limit",
			describe: ({ count }) =>
				`${plural(count, "clip")} asked for a speed outside 1% to 2000% and now ${count === 1 ? "plays" : "play"} at the nearest limit.`,
		});
	}
	const used = Math.round(clip.duration * rate);
	let trimStart = Math.round(clip.sourceStart);
	const over = trimStart + used - (link.duration ?? Number.POSITIVE_INFINITY);
	if (over > 0 && trimStart > 0 && over <= frame * Math.max(2, rate * 2)) {
		trimStart = Math.max(0, trimStart - Math.ceil(over));
	} else if (over > frame * Math.max(2, rate * 2)) {
		warnings.count({
			key: "too-short",
			name: link.name,
			describe: ({ count, names }) =>
				`${plural(count, "clip")} ${count === 1 ? "needs" : "need"} more footage than the file has (${names}). Check that the right file was linked.`,
		});
	}
	const sourceDuration = Math.max(link.duration ?? 0, trimStart + used);
	const before = time(trimStart);
	const after = time(sourceDuration - trimStart - used);
	const { reversed } = clip;
	return {
		trimStart: reversed ? after : before,
		trimEnd: reversed ? before : after,
		sourceDuration: time(sourceDuration),
		...(rate !== 1 || reversed ? { retime: { rate, maintainPitch: true, ...(reversed && { reverse: true }) } } : {}),
	};
}

function transitionsFor(track: ExchangeTrack, row: ExchangeClip[]) {
	const inRow = new Map(row.map((clip, index) => [clip.id, index]));
	const arriving = new Map<string, ElementTransition>();
	const leaving = new Map<string, ElementTransition>();
	for (const { type, inOffset, outOffset, fromId, toId } of track.transitions) {
		const index = inRow.get(toId ?? fromId ?? "");
		if (index === undefined) continue;
		const clip = row[index];
		const duration = time(Math.min(inOffset + outOffset, clip.duration));
		if (duration <= 0) continue;
		if (toId) arriving.set(clip.id, { type, duration });
		else leaving.set(clip.id, { type, duration });
	}
	// A new clip's own transition replaces the old clip's fade out.
	for (const [index, clip] of row.entries()) {
		const next = row[index + 1];
		if (next && arriving.has(next.id) && next.start - clipEnd(clip) <= TOUCHING_TICKS) {
			leaving.delete(clip.id);
		}
	}
	return (clip: ExchangeClip) => {
		const transitionIn = arriving.get(clip.id);
		const transitionOut = leaving.get(clip.id);
		return { ...(transitionIn && { transitionIn }), ...(transitionOut && { transitionOut }) };
	};
}

function buildPicture({
	clip,
	link,
	context,
}: {
	clip: ExchangeClip;
	link: LinkedMedia;
	context: BuildContext;
}): VideoElement | ImageElement {
	if (clip.transform.scaleX < 0 || clip.transform.scaleY < 0) {
		context.warnings.count({
			key: "mirrored",
			describe: ({ count }) =>
				`${plural(count, "mirrored clip")} ${wasWere(count)} turned back the normal way round.`,
		});
	}
	const shared = {
		id: context.createId(),
		name: clip.name,
		mediaId: link.id,
		startTime: time(clip.start),
		duration: time(clip.duration),
		hidden: !clip.enabled,
	};
	if (link.kind === "image") {
		return {
			...shared,
			type: "image",
			trimStart: time(0),
			trimEnd: time(0),
			params: { ...context.defaults.image, ...visualParams(clip, context) },
		};
	}
	return {
		...shared,
		...sourceTimes({ clip, link, context }),
		type: "video",
		isSourceAudioEnabled: clip.audio !== null,
		params: {
			...context.defaults.video,
			...visualParams(clip, context),
			...audioParams(clip, false),
		},
	};
}

function buildSound({
	clip,
	link,
	context,
}: {
	clip: ExchangeClip;
	link: LinkedMedia;
	context: BuildContext;
}): AudioElement {
	return {
		...sourceTimes({ clip, link, context }),
		id: context.createId(),
		type: "audio",
		sourceType: "upload",
		name: clip.name,
		mediaId: link.id,
		startTime: time(clip.start),
		duration: time(clip.duration),
		params: { ...context.defaults.audio, ...audioParams(clip, true) },
	};
}

function buildTitle({ clip, context }: { clip: ExchangeClip; context: BuildContext }): TextElement {
	const { title } = clip;
	const params: ParamValues = {
		...context.defaults.text,
		...visualParams(clip, context),
		content: title?.text ?? "",
	};
	if (title?.fontFamily) params.fontFamily = title.fontFamily;
	if (title?.fontSize) {
		params.fontSize =
			Math.round(((title.fontSize * FONT_UNITS_PER_HEIGHT) / context.titleHeight) * 100) / 100;
	}
	if (title?.color) params.color = title.color;
	if (title?.bold !== undefined) params.fontWeight = title.bold ? "bold" : "normal";
	if (title?.italic !== undefined) params.fontStyle = title.italic ? "italic" : "normal";
	if (title?.align) params.textAlign = title.align;
	return {
		id: context.createId(),
		type: "text",
		name: clip.name,
		startTime: time(clip.start),
		duration: time(clip.duration),
		trimStart: time(0),
		trimEnd: time(0),
		hidden: !clip.enabled,
		params,
	};
}

const overlaps = (a: ExchangeClip[], b: ExchangeClip[]) =>
	a.some((one) => b.some((two) => one.start < clipEnd(two) && two.start < clipEnd(one)));

/** The lowest layer with pictures, unless text sits underneath one of them. */
function findMainTrack(tracks: ExchangeTrack[]): number {
	const index = tracks.findIndex(({ clips }) => clips.some(({ mediaId }) => mediaId));
	if (index < 0) return -1;
	const below = tracks.slice(0, index).flatMap(({ clips }) => clips);
	return overlaps(below, tracks[index].clips) ? -1 : index;
}

/** Files nobody found keep their timing under an id that can be linked later. */
function linkEverything({
	timeline,
	links,
	createId,
}: {
	timeline: ExchangeTimeline;
	links: Map<string, LinkedMedia>;
	createId: () => string;
}): { links: Map<string, LinkedMedia>; offline: OfflineMedia[] } {
	const complete = new Map(links);
	const offline: OfflineMedia[] = [];
	for (const media of timeline.media) {
		if (links.has(media.id)) continue;
		const placeholderId = createId();
		offline.push({ ...media, placeholderId });
		complete.set(media.id, {
			id: placeholderId,
			kind: media.kind,
			name: media.name,
			duration: media.duration,
		});
	}
	return { links: complete, offline };
}

export function buildSceneTracks({
	timeline,
	canvasSize,
	links: found,
	defaults = {},
	createId,
	warnings,
}: {
	timeline: ExchangeTimeline;
	canvasSize: ExchangeSize;
	/** Project media by the timeline's media id. Others become placeholders. */
	links: Map<string, LinkedMedia>;
	/** Default settings per element type. */
	defaults?: ElementDefaults;
	createId: () => string;
	warnings: Warnings;
}): BuiltScene {
	const size = timeline.size ?? canvasSize;
	const { links, offline } = linkEverything({ timeline, links: found, createId });
	const context: BuildContext = {
		links,
		defaults,
		createId,
		warnings,
		frame: ticksPerFrame(timeline.rate),
		pixelScale: Math.min(canvasSize.width / size.width, canvasSize.height / size.height),
		titleHeight: size.height,
	};
	const linkOf = (clip: ExchangeClip) => links.get(clip.mediaId ?? "");
	const videoTrack = ({
		track,
		row,
		name,
	}: {
		track?: ExchangeTrack;
		row: ExchangeClip[];
		name: string;
	}): VideoTrack => {
		const transitions = track ? transitionsFor(track, row) : () => ({});
		return {
			id: createId(),
			name,
			type: "video",
			muted: track?.muted ?? false,
			hidden: track ? !track.enabled : false,
			elements: row.flatMap((clip) => {
				const link = linkOf(clip);
				return link ? [{ ...buildPicture({ clip, link, context }), ...transitions(clip) }] : [];
			}),
		};
	};

	const pictures = timeline.tracks.filter(({ kind }) => kind === "video");
	const mainIndex = findMainTrack(pictures);
	let main: VideoTrack | undefined;
	const layers: OverlayTrack[] = [];
	const audio: AudioTrack[] = [];
	const addSound = ({ track, clips }: { track: ExchangeTrack; clips: ExchangeClip[] }) => {
		for (const row of layerClips(clips)) {
			audio.push({
				id: createId(),
				name: track.name || "Audio track",
				type: "audio",
				muted: track.muted,
				elements: row.flatMap((clip) => {
					const link = linkOf(clip);
					return link ? [buildSound({ clip, link, context })] : [];
				}),
			});
		}
	};

	for (const [index, track] of pictures.entries()) {
		const isSound = (clip: ExchangeClip) => linkOf(clip)?.kind === "audio";
		const media = track.clips.filter((clip) => clip.mediaId && !isSound(clip));
		for (const row of layerClips(media)) {
			if (index === mainIndex && !main) {
				main = videoTrack({ track, row, name: "Main Track" });
			} else {
				layers.push(videoTrack({ track, row, name: track.name || "Video track" }));
			}
		}
		for (const row of layerClips(track.clips.filter(({ title }) => title))) {
			const transitions = transitionsFor(track, row);
			layers.push({
				id: createId(),
				name: track.name || "Text track",
				type: "text",
				hidden: !track.enabled,
				elements: row.map((clip) => ({ ...buildTitle({ clip, context }), ...transitions(clip) })),
			});
		}
		const misplaced = track.clips.filter(isSound);
		if (misplaced.length > 0) addSound({ track, clips: misplaced });
	}
	for (const track of timeline.tracks) {
		if (track.kind !== "audio") continue;
		addSound({ track, clips: track.clips.filter((clip) => linkOf(clip)?.kind !== "image") });
	}

	return {
		tracks: {
			overlay: layers.reverse(),
			main: main ?? videoTrack({ row: [], name: "Main Track" }),
			audio,
		},
		bookmarks: timeline.markers.map(({ time: at, duration, name, note, color }) => ({
			time: time(at),
			...([name, note].some(Boolean) && { note: [name, note].filter(Boolean).join(": ") }),
			...(color && { color }),
			...(duration > 0 && { duration: time(duration) }),
		})),
		offline,
	};
}
