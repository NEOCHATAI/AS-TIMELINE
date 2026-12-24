// Moving clips along the timeline without changing them.

import type { ElementRef, SceneTracks, TimelineElement } from "@/timeline/types";
import { addMediaTime, maxMediaTime, type MediaTime, minMediaTime, subMediaTime, ZERO_MEDIA_TIME } from "@/wasm";
import { allTracks, endOf, findClips, isTouching, mapTracks, neighboursOf, refOf } from "./clips";
import { withLinked } from "./links";
import { openTracks } from "./locks";

/** The clips that start at a moment or later, on one track or on all that aren't locked. */
export function clipsAfter({ tracks, time, trackId }: { tracks: SceneTracks; time: MediaTime; trackId?: string }): ElementRef[] {
	return allTracks(openTracks(tracks)).flatMap((track) =>
		trackId !== undefined && track.id !== trackId
			? []
			: track.elements.flatMap((element) => (element.startTime >= time || isTouching(element.startTime, time) ? [refOf({ track, element })] : [])),
	);
}

export interface MovePlan {
	/** How far the clips went: less than asked where there is no room. */
	deltaTime: MediaTime;
	tracks: SceneTracks;
	/** Whether it is the start of the main track that holds them back. */
	isAtMainStart: boolean;
}

/** Moves clips together until one of them meets a clip that stays, or the beginning. */
export function planMove({ tracks, clips, deltaTime }: { tracks: SceneTracks; clips: readonly ElementRef[]; deltaTime: MediaTime }): MovePlan {
	const found = findClips({ tracks, refs: clips });
	const moving = new Set(found.map(({ element }) => element.id));
	let moved = deltaTime;
	let isAtMainStart = false;
	for (const clip of found) {
		const { before, after } = neighboursOf(clip);
		const { startTime } = clip.element;
		if (!before && clip.track.id === tracks.main.id) {
			// The main track always starts at the beginning.
			isAtMainStart = true;
			moved = ZERO_MEDIA_TIME;
		} else if (deltaTime < 0 && !(before && moving.has(before.id))) {
			const room = subMediaTime({ a: before ? endOf(before) : ZERO_MEDIA_TIME, b: startTime });
			moved = maxMediaTime({ a: moved, b: minMediaTime({ a: room, b: ZERO_MEDIA_TIME }) });
		} else if (deltaTime > 0 && after && !moving.has(after.id)) {
			const room = subMediaTime({ a: after.startTime, b: endOf(clip.element) });
			moved = minMediaTime({ a: moved, b: maxMediaTime({ a: room, b: ZERO_MEDIA_TIME }) });
		}
	}
	const isMoving = ({ id }: TimelineElement) => moving.has(id);
	const after = mapTracks({
		tracks,
		change: ({ elements }) =>
			moved === 0 || !elements.some(isMoving)
				? elements
				: elements.map((element) =>
						isMoving(element) ? { ...element, startTime: addMediaTime({ a: element.startTime, b: moved }) } : element,
					),
	});
	return { deltaTime: moved, tracks: after, isAtMainStart };
}

/**
 * Closes the gaps between the clips of a track. What is linked with a clip, like
 * its sound, moves with it. A gap stays, or gets only smaller, where that would
 * push a linked clip into another one. A gap before the first clip is kept.
 */
export function planCloseGaps({ tracks, trackId }: { tracks: SceneTracks; trackId: string }): { tracks: SceneTracks; closed: number; kept: number } {
	const track = allTracks(tracks).find(({ id }) => id === trackId);
	if (!track) return { tracks, closed: 0, kept: 0 };
	const clips: TimelineElement[] = [...track.elements].sort((a, b) => a.startTime - b.startTime);

	const along = partnersByClip({ tracks, trackId, clips });
	let now = tracks;
	let closed = 0;
	let kept = 0;
	let end: MediaTime | null = null;
	for (const [index, clip] of clips.entries()) {
		const hadGap = index > 0 && !isTouching(endOf(clips[index - 1]), clip.startTime);
		const gap: MediaTime = end === null ? ZERO_MEDIA_TIME : subMediaTime({ a: end, b: clip.startTime });
		let moved: MediaTime = ZERO_MEDIA_TIME;
		if (gap < 0 && !isTouching(gap, 0)) {
			const partners = along.get(clip.id) ?? [];
			const plan = planMove({ tracks: now, clips: [{ trackId, elementId: clip.id }, ...partners], deltaTime: gap });
			now = plan.tracks;
			moved = plan.deltaTime;
			if (moved !== gap) kept++;
			else if (hadGap) closed++;
		}
		end = addMediaTime({ a: endOf(clip), b: moved });
	}
	return { tracks: now, closed, kept };
}

/** The linked clips on other tracks, each with the one clip of this track it is mostly under. */
function partnersByClip({
	tracks,
	trackId,
	clips,
}: {
	tracks: SceneTracks;
	trackId: string;
	clips: readonly TimelineElement[];
}): Map<string, ElementRef[]> {
	const along = new Map<string, ElementRef[]>();
	const linked = withLinked({ tracks, refs: clips.map(({ id }) => ({ trackId, elementId: id })) }).filter((ref) => ref.trackId !== trackId);
	for (const { track, element } of findClips({ tracks, refs: linked })) {
		const [mate] = clips
			.filter(({ linkId }) => linkId === element.linkId)
			.toSorted((a, b) => shared(b, element) - shared(a, element));
		if (mate) along.set(mate.id, [...(along.get(mate.id) ?? []), refOf({ track, element })]);
	}
	return along;
}

/** For how long two clips play together. Below zero is how far they are apart. */
const shared = (a: TimelineElement, b: TimelineElement): number => Math.min(endOf(a), endOf(b)) - Math.max(a.startTime, b.startTime);
