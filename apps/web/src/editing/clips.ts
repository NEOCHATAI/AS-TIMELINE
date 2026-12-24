// Finding clips and their neighbours in the tracks of a scene.

import {
	type ElementRef,
	RETIMABLE_ELEMENT_TYPES,
	type RetimableElement,
	type SceneTracks,
	type TimelineElement,
	type TimelineTrack,
} from "@/timeline/types";
import { addMediaTime, type MediaTime } from "@/wasm";

export interface FoundClip {
	track: TimelineTrack;
	element: TimelineElement;
}

/** Clips this close (1 ms, in ticks) touch. Speed changes can leave a tick of rounding between them. */
const TOUCHING = 120;

export function allTracks(tracks: SceneTracks): TimelineTrack[] {
	return [...tracks.overlay, tracks.main, ...tracks.audio];
}

/** Changes every track the same way. Tracks `change` gives back as they were stay the same object. */
export function mapTracks({
	tracks,
	change,
}: {
	tracks: SceneTracks;
	change: (args: { track: TimelineTrack; elements: TimelineElement[] }) => TimelineElement[];
}): SceneTracks {
	const apply = <TTrack extends TimelineTrack>(track: TTrack): TTrack => {
		const elements = change({ track, elements: track.elements });
		return elements === track.elements ? track : ({ ...track, elements } as TTrack);
	};
	return { overlay: tracks.overlay.map(apply), main: apply(tracks.main), audio: tracks.audio.map(apply) };
}

/** Moves clips along until none lies over the one before it. Gaps are used up first. */
export function pushApart({ tracks, trackIds }: { tracks: SceneTracks; trackIds: ReadonlySet<string> }): SceneTracks {
	return mapTracks({
		tracks,
		change: ({ track, elements }) => {
			if (!trackIds.has(track.id)) return elements;
			const starts = new Map<string, MediaTime>();
			let end: MediaTime | null = null;
			for (const element of elements.toSorted((a, b) => a.startTime - b.startTime)) {
				const start: MediaTime = end !== null && end > element.startTime ? end : element.startTime;
				if (start !== element.startTime) starts.set(element.id, start);
				end = addMediaTime({ a: start, b: element.duration });
			}
			if (starts.size === 0) return elements;
			return elements.map((element) => ({ ...element, startTime: starts.get(element.id) ?? element.startTime }));
		},
	});
}

/** A clip cut in the middle neither arrives nor leaves there. */
export function withoutMotion<TElement extends TimelineElement>({ element, edge }: { element: TElement; edge: "in" | "out" }): TElement {
	const key = `motion.${edge}`;
	return element.params[key] === undefined ? element : { ...element, params: { ...element.params, [key]: "none" } };
}

export function findClips({ tracks, refs }: { tracks: SceneTracks; refs: readonly ElementRef[] }): FoundClip[] {
	const byId = new Map(allTracks(tracks).map((track) => [track.id, track]));
	return refs.flatMap(({ trackId, elementId }) => {
		const track = byId.get(trackId);
		const element = track?.elements.find(({ id }) => id === elementId);
		return track && element ? [{ track, element }] : [];
	});
}

export const refOf = ({ track, element }: FoundClip): ElementRef => ({ trackId: track.id, elementId: element.id });

export const endOf = (element: TimelineElement): MediaTime => addMediaTime({ a: element.startTime, b: element.duration });

export const edgeOf = ({ element, side }: { element: TimelineElement; side: "left" | "right" }): MediaTime =>
	side === "left" ? element.startTime : endOf(element);

export const isTouching = (a: number, b: number): boolean => Math.abs(a - b) <= TOUCHING;

/** The clips right before and after one on its track, touching or not. */
export function neighboursOf({ track, element }: FoundClip): {
	before: TimelineElement | null;
	after: TimelineElement | null;
} {
	let before: TimelineElement | null = null;
	let after: TimelineElement | null = null;
	for (const other of track.elements) {
		if (other.id === element.id) continue;
		if (other.startTime < element.startTime) {
			if (!before || other.startTime > before.startTime) before = other;
		} else if (!after || other.startTime < after.startTime) after = other;
	}
	return { before, after };
}

/** The clip that touches one at its start or its end. */
export function touchingAt({ side, ...clip }: FoundClip & { side: "left" | "right" }): TimelineElement | null {
	const { before, after } = neighboursOf(clip);
	if (side === "left") return before && isTouching(endOf(before), clip.element.startTime) ? before : null;
	return after && isTouching(after.startTime, endOf(clip.element)) ? after : null;
}

/** Whether a clip plays a file, or a timeline, that can go on outside it. */
export function hasFootage(element: TimelineElement): element is RetimableElement {
	return RETIMABLE_ELEMENT_TYPES.some((type) => type === element.type);
}