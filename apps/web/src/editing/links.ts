// Clips that belong together. They share a `linkId`, and nothing else knows
// about the others: a clip whose partners are gone is just a clip.

import type { ElementRef, SceneTracks, TimelineElement } from "@/timeline/types";
import { generateUUID } from "@/utils/id";
import type { MediaTime } from "@/wasm";
import { allTracks, type FoundClip, findClips, isTouching, mapTracks, refOf } from "./clips";

type Linkable = Pick<TimelineElement, "linkId">;

/** These clips and the ones linked with them, but for those on locked tracks. */
export function withLinked({ tracks, refs }: { tracks: SceneTracks; refs: readonly ElementRef[] }): ElementRef[] {
	const links = new Set(findClips({ tracks, refs }).flatMap(({ element }) => element.linkId ?? []));
	if (links.size === 0) return [...refs];
	const taken = new Set(refs.map(({ elementId }) => elementId));
	const partners = allTracks(tracks).flatMap((track) =>
		track.locked
			? []
			: track.elements.flatMap((element) =>
					element.linkId !== undefined && links.has(element.linkId) && !taken.has(element.id) ? [refOf({ track, element })] : [],
				),
	);
	return [...refs, ...partners];
}

/**
 * What goes along with a clip that is dragged, itself first. Someone who picked
 * the clip out of its group (Alt-click) moves only what is picked.
 */
export function companionsOf({
	tracks,
	clip,
	selected,
}: {
	tracks: SceneTracks;
	clip: ElementRef;
	selected: readonly ElementRef[];
}): ElementRef[] {
	const linked = withLinked({ tracks, refs: [clip] });
	const picked = new Set(selected.map(({ elementId }) => elementId));
	return picked.has(clip.elementId) ? linked.filter(({ elementId }) => picked.has(elementId)) : linked;
}

/** Of a clip and what goes along with it, those that play the same file: a picture and its sound. */
export function inSync({ tracks, clips }: { tracks: SceneTracks; clips: readonly ElementRef[] }): ElementRef[] {
	const [lead, ...others] = findClips({ tracks, refs: clips });
	if (!lead) return [];
	const file = fileOf(lead.element);
	return [lead, ...others.filter(({ element }) => file !== undefined && fileOf(element) === file)].map(refOf);
}

/** The sound that was taken out of a video clip, if it is still under it. */
export function findSoundOf({ tracks, element }: { tracks: SceneTracks; element: TimelineElement }): ElementRef | null {
	if (element.type !== "video" || element.isSourceAudioEnabled !== false) return null;
	let best: { clip: FoundClip; shared: number } | null = null;
	for (const track of tracks.audio) {
		if (track.locked) continue;
		for (const other of track.elements) {
			if (fileOf(other) !== element.mediaId) continue;
			const shared =
				Math.min(element.startTime + element.duration, other.startTime + other.duration) - Math.max(element.startTime, other.startTime);
			if (shared > (best?.shared ?? 0)) best = { clip: { track, element: other }, shared };
		}
	}
	return best && refOf(best.clip);
}

/** Whether these clips are all of one group. */
export function isOneGroup({ tracks, refs }: { tracks: SceneTracks; refs: readonly ElementRef[] }): boolean {
	const [first, ...others] = findClips({ tracks, refs });
	return first?.element.linkId !== undefined && others.length > 0 && others.every(({ element }) => element.linkId === first.element.linkId);
}

/**
 * The clip that settings and handles are about. For a picture selected with its
 * linked sound that is the picture, as if it were selected alone.
 */
export function editedClips({ tracks, selected }: { tracks: SceneTracks; selected: readonly ElementRef[] }): readonly ElementRef[] {
	if (selected.length < 2 || !isOneGroup({ tracks, refs: selected })) return selected;
	const seen = findClips({ tracks, refs: selected }).filter(({ element }) => element.type !== "audio");
	return seen.length === 1 ? seen.map(refOf) : selected;
}

/** Gives copies new links: they belong together as the originals did, but not with the originals. */
export function linkCopies(): <TElement extends Linkable>(copy: TElement) => TElement {
	const renewed = new Map<string, string>();
	return (copy) => {
		if (copy.linkId === undefined) return copy;
		const linkId = renewed.get(copy.linkId) ?? generateUUID();
		renewed.set(copy.linkId, linkId);
		return { ...copy, linkId };
	};
}

/**
 * Splits groups that were cut at a moment in two: what comes after the cut stays
 * together, and no longer goes along with what comes before. `pieces` are the
 * new clips that start there.
 */
export function splitLinks({ tracks, time, pieces }: { tracks: SceneTracks; time: MediaTime; pieces: ReadonlySet<string> }): SceneTracks {
	const cut = new Set(
		allTracks(tracks).flatMap(({ elements }) => elements.flatMap(({ id, linkId }) => (linkId !== undefined && pieces.has(id) ? [linkId] : []))),
	);
	if (cut.size === 0) return tracks;
	const relink = linkCopies();
	const isAfter = ({ linkId, startTime }: TimelineElement) =>
		linkId !== undefined && cut.has(linkId) && (startTime >= time || isTouching(startTime, time));
	return mapTracks({
		tracks,
		change: ({ elements }) => (elements.some(isAfter) ? elements.map((element) => (isAfter(element) ? relink(element) : element)) : elements),
	});
}

const fileOf = (element: TimelineElement): string | undefined => ("mediaId" in element ? element.mediaId : undefined);