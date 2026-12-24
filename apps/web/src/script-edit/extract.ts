// Takes stretches of time out of the whole timeline and closes the gaps, the way
// text editing needs it: people talking are cut, what runs underneath flows on.

import { closeGaps, keptRanges, normalizeRanges, type TickRange } from "@/audio-fx/cut-ranges";
import type { MediaAsset } from "@/media/types";
import { cutToRange } from "@/nested/cut";
import { isCaption } from "@/subtitles/restyle";
import type { Bookmark, SceneTracks, TimelineElement, TimelineTrack } from "@/timeline";
import { hasMediaId } from "@/timeline/element-utils";
import { generateUUID } from "@/utils/id";
import { type MediaTime, roundMediaTime } from "@/wasm";
import { trimCaption } from "./captions";
import type { ScriptWord, Transcripts } from "./types";

/**
 * Long enough that a cut never clicks. Two of these meeting become a crossfade that
 * reaches this far into the part that was cut, so a longer one would let it be heard.
 */
const JOIN_SECONDS = 0.015;

const ticks = (time: number): MediaTime => roundMediaTime({ time });
const endOf = ({ startTime, duration }: TimelineElement) => startTime + duration;
const allElements = ({ overlay, main, audio }: SceneTracks): TimelineElement[] => [main, ...overlay, ...audio].flatMap(({ elements }) => elements as TimelineElement[]);

/** Locked tracks stay exactly as they are. */
export const isLocked = (track: TimelineTrack): boolean => "locked" in track && track.locked === true;

/**
 * Which clips are cut in the middle. The others keep going where the timeline
 * closes, and end that much sooner: music must not skip, a title not start over.
 */
function clipsToCut({ tracks, mediaAssets, transcripts, words }: { tracks: SceneTracks; mediaAssets: readonly MediaAsset[]; transcripts: Transcripts; words: readonly ScriptWord[] }): Set<string> {
	const assets = new Map(mediaAssets.map((asset) => [asset.id, asset]));
	const talking = new Set(words.flatMap(({ clipId }) => (clipId ? [clipId] : [])));
	return new Set(
		allElements(tracks).flatMap((element) => {
			if (!hasMediaId(element) || element.type === "image") return [];
			// The same recording elsewhere, such as the video some audio was taken from, has to stay in step.
			const isTalking = talking.has(element.id) || (transcripts[element.mediaId]?.words.length ?? 0) > 0;
			// A picture that came with sound may show the person talking, whichever microphone is used.
			const mayShowLips = element.type === "video" && assets.get(element.mediaId)?.hasAudio !== false;
			// A silenced recording is there to line up with the rest.
			const isSpare = element.type === "audio" && element.params.muted === true;
			return isTalking || mayShowLips || isSpare ? [element.id] : [];
		}),
	);
}

const fadeOf = (element: TimelineElement, key: "audio.fadeIn" | "audio.fadeOut") => {
	const value = element.params[key];
	return typeof value === "number" ? value : 0;
};

/** The pieces of a clip that are left, moved together. */
function cutClip({ element, cuts }: { element: TimelineElement; cuts: readonly TickRange[] }): TimelineElement[] {
	const whole = { start: element.startTime as number, end: endOf(element) };
	const kept = keptRanges(whole, cuts);
	return kept.flatMap((range, index) => {
		const piece = cutToRange({ element, from: ticks(range.start), to: ticks(range.end) });
		if (!piece) return [];
		const startTime = ticks(closeGaps(range.start, cuts));
		const id = index === 0 ? element.id : generateUUID();
		if (element.type !== "video" && element.type !== "audio") return [{ ...piece, id, startTime }];
		const isFirst = index === 0;
		const isLast = index === kept.length - 1;
		const fades = {
			// A fade set by hand stays at the ends of what was one clip.
			...(range.start > whole.start && { "audio.fadeIn": isFirst ? Math.max(JOIN_SECONDS, fadeOf(element, "audio.fadeIn")) : JOIN_SECONDS }),
			...(range.end < whole.end && { "audio.fadeOut": isLast ? Math.max(JOIN_SECONDS, fadeOf(element, "audio.fadeOut")) : JOIN_SECONDS }),
		};
		return [{ ...piece, id, startTime, params: { ...piece.params, ...fades } } as TimelineElement];
	});
}

/** A clip that carries on over the cuts and is only as much shorter as the timeline is. */
function flowOn({ element, cuts }: { element: TimelineElement; cuts: readonly TickRange[] }): TimelineElement[] {
	const startTime = ticks(closeGaps(element.startTime, cuts));
	const duration = ticks(closeGaps(endOf(element), cuts) - startTime);
	const piece = cutToRange({ element, from: element.startTime, to: ticks(element.startTime + duration) });
	if (!piece) return [];
	return [piece.startTime === startTime ? piece : { ...piece, startTime }];
}

/** Takes `cuts` out of every track that isn't locked. */
export function extract({
	tracks,
	bookmarks,
	cuts: wanted,
	words,
	mediaAssets,
	transcripts,
}: {
	tracks: SceneTracks;
	bookmarks: Bookmark[];
	/** Timeline ticks. */
	cuts: readonly TickRange[];
	/** What is said on the timeline now. */
	words: readonly ScriptWord[];
	mediaAssets: readonly MediaAsset[];
	transcripts: Transcripts;
}): { tracks: SceneTracks; bookmarks: Bookmark[] } {
	const cuts = normalizeRanges(wanted);
	if (cuts.length === 0) return { tracks, bookmarks };
	const toCut = clipsToCut({ tracks, mediaAssets, transcripts, words });
	const taken = words.filter((word) => !word.isCut && word.text && cuts.some(({ start, end }) => (word.start + word.end) / 2 >= start && (word.start + word.end) / 2 < end));

	const apply = <TTrack extends TimelineTrack>(track: TTrack): TTrack => {
		if (isLocked(track)) return track;
		const elements = (track.elements as TimelineElement[]).flatMap((element) => {
			if (endOf(element) <= cuts[0].start) return [element];
			if (toCut.has(element.id)) return cutClip({ element, cuts });
			if (isCaption(element)) return trimCaption({ caption: element, cuts, taken });
			return flowOn({ element, cuts });
		});
		return { ...track, elements };
	};
	const after = { overlay: tracks.overlay.map(apply), main: apply(tracks.main), audio: tracks.audio.map(apply) };
	return { tracks: after, bookmarks: moveBookmarks({ bookmarks, cuts, before: tracks, after }) };
}

/** Markers move along with what they mark. Beat markers belong to the music under them. */
function moveBookmarks({ bookmarks, cuts, before, after }: { bookmarks: Bookmark[]; cuts: readonly TickRange[]; before: SceneTracks; after: SceneTracks }): Bookmark[] {
	if (bookmarks.every(({ time, duration = 0 }) => time + duration <= cuts[0].start)) return bookmarks;
	const now = new Map(after.audio.flatMap(({ elements }) => elements).map((element) => [element.id, element]));
	const music = before.audio.flatMap(({ elements }) =>
		elements.flatMap((clip) => {
			const moved = now.get(clip.id);
			const isWhole = moved !== undefined && moved.trimStart === clip.trimStart && moved.duration === closeGaps(endOf(clip), cuts) - closeGaps(clip.startTime, cuts);
			return isWhole ? [{ clip, moved }] : [];
		}),
	);
	return bookmarks.flatMap((bookmark) => {
		const { time, duration } = bookmark;
		const under = bookmark.note === "Beat" ? music.find(({ clip }) => time >= clip.startTime && time < endOf(clip)) : undefined;
		if (under) {
			const moved = time - under.clip.startTime + under.moved.startTime;
			return moved < endOf(under.moved) ? [{ ...bookmark, time: ticks(moved) }] : [];
		}
		const start = closeGaps(time, cuts);
		return [{ ...bookmark, time: ticks(start), ...(duration !== undefined && { duration: ticks(closeGaps(time + duration, cuts) - start) }) }];
	});
}
