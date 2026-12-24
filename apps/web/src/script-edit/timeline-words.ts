// Finds where each word of the recordings is heard on the timeline. Nothing about
// it is stored, so it is always true to the clips, also after an undo.

import { audibleElement } from "@/audio-fx/engine/plan";
import type { MediaAsset } from "@/media/types";
import { getClipTimeAtFileTime, getFileTimeAtClipTime } from "@/retime";
import { canTrackHaveAudio, type SceneTracks, type TimelineElement } from "@/timeline";
import { hasMediaId } from "@/timeline/element-utils";
import { TICKS_PER_SECOND } from "@/wasm";
import { missingStretches } from "./transcripts";
import type { ScriptWord, SpokenWord, Stretch, Transcripts } from "./types";

/** A clip can start with this much of a pause before that counts as a pause of its own. */
const LEAD_SECONDS = 0.8;
/** Two microphones hear the same word at nearly the same moment. */
const ECHO_SECONDS = 0.25;

/** A word in the time of whatever a clip plays: a file, or the timeline inside it. In ticks. */
interface SourceWord {
	key: string;
	mediaId: string;
	at: number;
	text: string;
	start: number;
	end: number;
	before: Stretch;
	after: Stretch;
}

/** A clip whose sound is heard, playing forwards. */
interface HeardClip {
	element: TimelineElement & { mediaId: string; trimStart: number; trimEnd: number };
	/** The part of its media it plays, in ticks. */
	from: number;
	to: number;
}

type MediaById = ReadonlyMap<string, MediaAsset>;

export function heardClips({ tracks, media }: { tracks: SceneTracks; media: MediaById }): HeardClip[] {
	return [tracks.main, ...tracks.overlay, ...tracks.audio].flatMap((track) => {
		if (!canTrackHaveAudio(track) || track.muted) return [];
		return (track.elements as TimelineElement[]).flatMap((candidate) => {
			const element = audibleElement({ element: candidate, media });
			// Nobody can read what is said backwards.
			if (!element || !hasMediaId(element) || element.retime?.reverse) return [];
			return [{
				element,
				from: getFileTimeAtClipTime({ footage: element, clipTime: 0 }),
				to: getFileTimeAtClipTime({ footage: element, clipTime: element.duration }),
			}];
		});
	});
}

/** The parts of each media file that are heard, also through timelines inside clips. In seconds. */
export function usedStretches({ tracks, media }: { tracks: SceneTracks; media: MediaById }): Map<string, Stretch[]> {
	const used = new Map<string, Stretch[]>();
	const visit = ({ within, inside }: { within: SceneTracks; inside: readonly string[] }) => {
		for (const { element, from, to } of heardClips({ tracks: within, media })) {
			const nested = media.get(element.mediaId)?.nested;
			if (nested) {
				if (!inside.includes(nested.sceneId)) visit({ within: nested.tracks, inside: [...inside, nested.sceneId] });
				continue;
			}
			used.set(element.mediaId, [...(used.get(element.mediaId) ?? []), [from / TICKS_PER_SECOND, to / TICKS_PER_SECOND]]);
		}
	};
	visit({ within: tracks, inside: [] });
	return used;
}

/** Whether something is heard on the timeline that has no text yet. */
export function hasUnheard({ tracks, mediaAssets, transcripts }: { tracks: SceneTracks; mediaAssets: readonly MediaAsset[]; transcripts: Transcripts }): boolean {
	const media = new Map(mediaAssets.map((asset) => [asset.id, asset]));
	return [...usedStretches({ tracks, media })].some(([mediaId, used]) => {
		const duration = media.get(mediaId)?.duration || Math.max(...used.map(([, to]) => to));
		return missingStretches({ used, heard: transcripts[mediaId]?.heard ?? [], duration }).length > 0;
	});
}

const middle = ({ start, end }: { start: number; end: number }) => (start + end) / 2;

/** The first word whose middle is at or after `time`. */
function firstFrom({ words, time }: { words: readonly SpokenWord[]; time: number }): number {
	let low = 0;
	let high = words.length;
	while (low < high) {
		const half = (low + high) >> 1;
		if (middle(words[half]) < time) low = half + 1;
		else high = half;
	}
	return low;
}

const ticks = (seconds: number) => Math.round(seconds * TICKS_PER_SECOND);

/** The words of a file said between two of its moments. */
function wordsBetween({ transcripts, mediaId, from, to }: { transcripts: Transcripts; mediaId: string; from: number; to: number }): SourceWord[] {
	const words = transcripts[mediaId]?.words ?? [];
	const found: SourceWord[] = [];
	const until = to / TICKS_PER_SECOND;
	for (let index = firstFrom({ words, time: from / TICKS_PER_SECOND }); index < words.length && middle(words[index]) < until; index++) {
		const { text, start, end, before, after } = words[index];
		found.push({
			key: `${mediaId}@${start}`,
			mediaId,
			at: start,
			text,
			start: ticks(start),
			end: ticks(end),
			before: [ticks(before[0]), ticks(before[1])],
			after: [ticks(after[0]), ticks(after[1])],
		});
	}
	return found;
}

/** Moves words from the time of a clip's media to the time of the timeline it is on. */
function placeWords({ clip: { element, from, to }, words }: { clip: HeardClip; words: readonly SourceWord[] }): SourceWord[] {
	const { startTime, duration, id } = element;
	const place = (time: number) => Math.round(startTime + Math.min(duration, Math.max(0, getClipTimeAtFileTime({ footage: element, fileTime: time }))));
	const lead = LEAD_SECONDS * TICKS_PER_SECOND;
	return words.map((word) => {
		const start = place(word.start);
		const before: Stretch = [place(word.before[0]), place(word.before[1])];
		const after: Stretch = [place(word.after[0]), place(word.after[1])];
		// The last bit of a pause at the edge of a clip goes along with the word.
		const isFirst = word.before[0] <= from && before[1] - startTime < lead;
		const isLast = word.after[1] >= to && startTime + duration - after[0] < lead;
		return {
			...word,
			key: `${id}/${word.key}`,
			start,
			end: Math.max(start + 1, place(word.end)),
			before: isFirst ? [startTime, startTime] : before,
			after: isLast ? [startTime + duration, startTime + duration] : after,
		};
	});
}

function wordsOnTracks({
	tracks,
	media,
	transcripts,
	inside,
}: {
	tracks: SceneTracks;
	media: MediaById;
	transcripts: Transcripts;
	inside: readonly string[];
}): { clip: HeardClip; words: SourceWord[] }[] {
	return heardClips({ tracks, media }).map((clip) => {
		const { mediaId } = clip.element;
		const nested = media.get(mediaId)?.nested;
		if (!nested) return { clip, words: placeWords({ clip, words: wordsBetween({ transcripts, mediaId, from: clip.from, to: clip.to }) }) };
		if (inside.includes(nested.sceneId)) return { clip, words: [] };
		const within = wordsOnTracks({ tracks: nested.tracks, media, transcripts, inside: [...inside, nested.sceneId] })
			.flatMap(({ words }) => words)
			.filter((word) => middle(word) >= clip.from && middle(word) < clip.to);
		return { clip, words: placeWords({ clip, words: within }) };
	});
}

/** The whole frame nearest the middle of a quiet stretch, or the edge of the clip when that is as near. */
function cutPoint({ quiet: [from, to], edges, ticksPerFrame }: { quiet: Stretch; edges: Stretch; ticksPerFrame: number }): number {
	const centre = (from + to) / 2;
	const frame = Math.round(Math.round(centre / ticksPerFrame) * ticksPerFrame);
	return edges.find((edge) => Math.abs(edge - frame) < ticksPerFrame) ?? frame;
}

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Leaves out words that a second microphone picked up as well. */
function withoutEchoes(words: ScriptWord[]): ScriptWord[] {
	const near = ECHO_SECONDS * TICKS_PER_SECOND;
	return words.filter((word, index) => {
		if (word.isCut) return true;
		for (let earlier = index - 1; earlier >= 0 && word.start - words[earlier].start <= near; earlier--) {
			const other = words[earlier];
			if (!other.isCut && other.clipId !== word.clipId && plain(other.text) === plain(word.text)) return false;
		}
		return true;
	});
}

/** Words that lie between two clips of one recording, or before or after them, and are heard nowhere. */
function cutWords({ clips, transcripts }: { clips: readonly HeardClip[]; transcripts: Transcripts }): ScriptWord[] {
	const byMedia = Map.groupBy(clips, ({ element }) => element.mediaId);
	return [...byMedia].flatMap(([mediaId, used]) => {
		if (!transcripts[mediaId]) return [];
		const heard = used.map(({ from, to }): Stretch => [from, to]);
		const shown = new Set<string>();
		const missing = ({ from, to, time }: { from: number; to: number; time: number }) =>
			wordsBetween({ transcripts, mediaId, from, to }).flatMap(({ before: _before, after: _after, ...word }): ScriptWord[] => {
				const at = middle(word);
				if (!word.text || shown.has(word.key) || heard.some(([start, end]) => at >= start && at < end)) return [];
				shown.add(word.key);
				return [{ ...word, key: `cut/${word.key}`, clipId: "", start: time, end: time, cutStart: time, cutEnd: time, isCut: true }];
			});
		const inOrder = used.toSorted((a, b) => a.element.startTime - b.element.startTime);
		const last = inOrder[inOrder.length - 1];
		return [
			...missing({ from: 0, to: Math.min(...heard.map(([from]) => from)), time: inOrder[0].element.startTime }),
			...inOrder.slice(1).flatMap(({ element, from }, index) => missing({ from: inOrder[index].to, to: from, time: element.startTime })),
			...missing({ from: Math.max(...heard.map(([, to]) => to)), to: Number.POSITIVE_INFINITY, time: last.element.startTime + last.element.duration }),
		];
	});
}

/** Everything said on a timeline, in order. Words that were cut are marked, at the place they were. */
export function scriptWords({
	tracks,
	mediaAssets,
	transcripts,
	ticksPerFrame,
}: {
	tracks: SceneTracks;
	mediaAssets: readonly MediaAsset[];
	transcripts: Transcripts;
	ticksPerFrame: number;
}): ScriptWord[] {
	const media = new Map(mediaAssets.map((asset) => [asset.id, asset]));
	const onTracks = wordsOnTracks({ tracks, media, transcripts, inside: [] });
	const heard = onTracks.flatMap(({ clip: { element }, words }) => {
		const edges: Stretch = [element.startTime, element.startTime + element.duration];
		return words.map(({ before, after, ...word }): ScriptWord => {
			const cutStart = cutPoint({ quiet: before, edges, ticksPerFrame });
			const cutEnd = cutPoint({ quiet: after, edges, ticksPerFrame });
			return { ...word, clipId: element.id, cutStart, cutEnd, isCut: false };
		});
	});
	const cut = cutWords({ clips: onTracks.map(({ clip }) => clip), transcripts });
	// Sorting keeps equal ones in place, so cut words come before the word that follows them.
	return withoutEchoes([...cut, ...heard].toSorted((a, b) => a.start - b.start));
}
