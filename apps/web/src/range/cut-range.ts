import { splitLinks } from "@/editing/links";
import type { Bookmark, SceneTracks, TimelineElement, TimelineTrack } from "@/timeline";
import { generateUUID } from "@/utils/id";
import { type MediaTime, roundMediaTime, subMediaTime } from "@/wasm";
import type { TimeRange } from "./marks";
import { sliceElement } from "./slice";

/** Tracks can be locked in newer projects; those are never changed. */
export function isLocked(track: TimelineTrack): boolean {
	return "locked" in track && track.locked === true;
}

/** Applies a change to the clips of every track that isn't locked. Unchanged tracks stay the same object. */
export function changeClips({
	tracks,
	change,
}: {
	tracks: SceneTracks;
	change: (element: TimelineElement, track: TimelineTrack) => TimelineElement[];
}): SceneTracks {
	const apply = <TTrack extends TimelineTrack>(track: TTrack): TTrack => {
		if (isLocked(track)) return track;
		const before: TimelineElement[] = track.elements;
		const elements = before.flatMap((element) => change(element, track));
		const isSame = elements.length === before.length && elements.every((element, index) => element === before[index]);
		return isSame ? track : { ...track, elements };
	};
	return { overlay: tracks.overlay.map(apply), main: apply(tracks.main), audio: tracks.audio.map(apply) };
}

/** What is left of a clip outside the range, still at its old place. */
export function cutOut({ element, range }: { element: TimelineElement; range: TimeRange }): TimelineElement[] {
	const { startTime, duration, id } = element;
	const end = startTime + duration;
	if (end <= range.start || startTime >= range.end) return [element];
	const pieces: TimelineElement[] = [];
	if (startTime < range.start) {
		pieces.push(sliceElement({ element, from: 0 as MediaTime, to: subMediaTime({ a: range.start, b: startTime }) }));
	}
	if (end > range.end) {
		pieces.push(
			sliceElement({
				element,
				from: subMediaTime({ a: range.end, b: startTime }),
				to: duration,
				id: pieces.length > 0 ? generateUUID() : id,
			}),
		);
	}
	return pieces;
}

/** Takes a stretch out of all tracks. With `closeGap`, everything after it moves up. */
export function cutRange({
	tracks,
	range,
	closeGap,
}: {
	tracks: SceneTracks;
	range: TimeRange;
	closeGap: boolean;
}): SceneTracks {
	const length = range.end - range.start;
	const pieces = new Set<string>();
	const cut = changeClips({
		tracks,
		change: (element) => {
			const kept = cutOut({ element, range });
			if (kept.length === 2) pieces.add(kept[1].id);
			if (!closeGap) return kept;
			return kept.map((piece) =>
				piece.startTime >= range.end
					? { ...piece, startTime: roundMediaTime({ time: piece.startTime - length }) }
					: piece,
			);
		},
	});
	return splitLinks({ tracks: cut, time: closeGap ? range.start : range.end, pieces });
}

/** Markers move up with the clips; the ones that were in the stretch go with it. */
export function cutBookmarks({ bookmarks, range }: { bookmarks: Bookmark[]; range: TimeRange }): Bookmark[] {
	const length = range.end - range.start;
	return bookmarks.flatMap((bookmark) => {
		const { time, duration = 0 } = bookmark;
		if (time >= range.end) return [{ ...bookmark, time: roundMediaTime({ time: time - length }) }];
		if (time >= range.start) return [];
		const lost = Math.max(0, Math.min(time + duration, range.end) - range.start);
		return [lost > 0 ? { ...bookmark, duration: roundMediaTime({ time: duration - lost }) } : bookmark];
	});
}
