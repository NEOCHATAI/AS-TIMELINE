import { splitLinks } from "@/editing/links";
import { changeClips, cutOut, isLocked } from "@/range/cut-range";
import type { TimeRange } from "@/range/marks";
import { sliceElement } from "@/range/slice";
import type { Bookmark, ElementRef, SceneTracks, TimelineElement } from "@/timeline";
import { buildEmptyTrack } from "@/timeline/placement";
import { updateTrackInSceneTracks } from "@/timeline/track-element-update";
import { generateUUID } from "@/utils/id";
import { type MediaTime, roundMediaTime, subMediaTime, ZERO_MEDIA_TIME } from "@/wasm";

/** Pushes what comes later, replaces what is there, or adds to the end. */
export type PlaceMode = "insert" | "overwrite" | "append";

/**
 * Puts a clip on the timeline. Pictures go to the main track, sound to the
 * first audio track that isn't locked.
 */
export function placeClip({
	tracks,
	clip,
	mode,
}: {
	tracks: SceneTracks;
	/** Starts where it should go. Appending works that out itself. */
	clip: TimelineElement;
	mode: PlaceMode;
}): { tracks: SceneTracks; placed: TimelineElement; ref: ElementRef } {
	const range = { start: clip.startTime, end: roundMediaTime({ time: clip.startTime + clip.duration }) };
	const { tracks: ready, trackId } =
		clip.type === "audio" ? pickAudioTrack({ tracks, range, mode }) : pickMainTrack({ tracks });

	const startTime = mode === "append" ? endOfTrack({ tracks: ready, trackId }) : clip.startTime;
	const placed = { ...clip, startTime };
	const withRoom =
		mode === "insert"
			? openGap({ tracks: ready, at: startTime, length: clip.duration })
			: mode === "overwrite"
				? changeClips({
						tracks: ready,
						change: (element, track) => (track.id === trackId ? cutOut({ element, range }) : [element]),
					})
				: ready;
	return {
		tracks: addTo({ tracks: withRoom, trackId, clip: placed }),
		placed,
		ref: { trackId, elementId: clip.id },
	};
}

/** Moves everything from `at` on to the right, on all tracks. A clip that is playing there is split. */
export function openGap({ tracks, at, length }: { tracks: SceneTracks; at: MediaTime; length: MediaTime }): SceneTracks {
	const later = (time: number) => roundMediaTime({ time: time + length });
	const pieces = new Set<string>();
	const opened = changeClips({
		tracks,
		change: (element, track) => {
			const { startTime, duration } = element;
			if (startTime + duration <= at) {
				const isParted = startTime + duration === at && element.transitionOut && startsAt({ track, at });
				return [isParted ? { ...element, transitionOut: undefined } : element];
			}
			if (startTime >= at) {
				const isParted = startTime === at && element.transitionIn && endsAt({ track, at });
				return [{ ...element, startTime: later(startTime), ...(isParted && { transitionIn: undefined }) }];
			}
			const split = subMediaTime({ a: at, b: startTime });
			const right = sliceElement({ element, from: split, to: duration, id: generateUUID() });
			pieces.add(right.id);
			return [sliceElement({ element, from: ZERO_MEDIA_TIME, to: split }), { ...right, startTime: later(right.startTime) }];
		},
	});
	return splitLinks({ tracks: opened, time: later(at), pieces });
}

/** Markers from there on move along with the clips. */
export function pushBookmarks({ bookmarks, at, length }: { bookmarks: Bookmark[]; at: MediaTime; length: MediaTime }): Bookmark[] {
	if (!bookmarks.some(({ time }) => time >= at)) return bookmarks;
	return bookmarks.map((bookmark) =>
		bookmark.time >= at ? { ...bookmark, time: roundMediaTime({ time: bookmark.time + length }) } : bookmark,
	);
}

type Clips = { elements: readonly TimelineElement[] };

const startsAt = ({ track, at }: { track: Clips; at: MediaTime }) => track.elements.some(({ startTime }) => startTime === at);
const endsAt = ({ track, at }: { track: Clips; at: MediaTime }) =>
	track.elements.some(({ startTime, duration }) => startTime + duration === at);

function pickMainTrack({ tracks }: { tracks: SceneTracks }): { tracks: SceneTracks; trackId: string } {
	if (isLocked(tracks.main)) throw new Error("The main track is locked. Unlock it first.");
	return { tracks, trackId: tracks.main.id };
}

function pickAudioTrack({
	tracks,
	range,
	mode,
}: {
	tracks: SceneTracks;
	range: TimeRange;
	mode: PlaceMode;
}): { tracks: SceneTracks; trackId: string } {
	const open = tracks.audio.filter((track) => !isLocked(track));
	// Music is only replaced when no other track has room there.
	const free = open.find(({ elements }) =>
		elements.every(({ startTime, duration }) => startTime + duration <= range.start || startTime >= range.end),
	);
	const track = (mode === "overwrite" ? free : undefined) ?? open[0];
	if (track) return { tracks, trackId: track.id };
	const added = buildEmptyTrack({ id: generateUUID(), type: "audio" });
	return { tracks: { ...tracks, audio: [...tracks.audio, added] }, trackId: added.id };
}

function endOfTrack({ tracks, trackId }: { tracks: SceneTracks; trackId: string }): MediaTime {
	const track = [tracks.main, ...tracks.audio].find(({ id }) => id === trackId);
	const ends = (track?.elements ?? []).map(({ startTime, duration }) => startTime + duration);
	return roundMediaTime({ time: Math.max(0, ...ends) });
}

function addTo({ tracks, trackId, clip }: { tracks: SceneTracks; trackId: string; clip: TimelineElement }): SceneTracks {
	return updateTrackInSceneTracks({
		tracks,
		trackId,
		update: (track) => ({ ...track, elements: [...track.elements, clip] }) as typeof track,
	});
}
