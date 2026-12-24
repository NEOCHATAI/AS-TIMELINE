// Track mattes: which clips are stencils for which others.

import type { TimelineElement, VisualElement } from "@/timeline";
import { linkedClips, overlaps, type Placed } from "./clip-link";
import { isController } from "./controller";
import { compositingOf, type MatteMode } from "./types";

/** A track as far as stencils are concerned. */
export interface MatteTrack {
	id: string;
	hidden?: boolean;
	elements: readonly TimelineElement[];
}

export interface MatteLinks {
	/** For clips shown inside others: the ids of those others. */
	stencilsOf: ReadonlyMap<string, readonly string[]>;
	/** Clips that are only seen through the ones they cut out. */
	stencils: ReadonlySet<string>;
}

const NONE: MatteLinks = { stencilsOf: new Map(), stencils: new Set() };

/** Whether a clip has a place on the canvas. A controller has one too, though it is never seen. */
export const hasPlace = (element: TimelineElement): element is VisualElement => element.type !== "audio" && element.type !== "effect";

export const hasPicture = (element: TimelineElement): element is VisualElement => hasPlace(element) && !isController(element);

export const isInverted = (mode: MatteMode): boolean => mode === "alpha-inverted" || mode === "luma-inverted";

export const isByBrightness = (mode: MatteMode): boolean => mode === "luma" || mode === "luma-inverted";

const isHidden = (element: TimelineElement) => "hidden" in element && element.hidden === true;

/**
 * The clips that cut out `element`, wherever they overlap it in time. A hidden
 * stencil still works: it isn't seen by itself either way.
 */
export function stencilsFor({
	element,
	tracks,
}: {
	element: TimelineElement;
	/** From the top one down. */
	tracks: readonly MatteTrack[];
}): Placed<VisualElement>[] {
	const { matte } = compositingOf(element);
	if (!matte) return [];
	const during = (track: MatteTrack) =>
		track.elements
			.filter(hasPicture)
			.filter((other) => other.id !== element.id && overlaps(other, element))
			.map((other) => ({ trackId: track.id, element: other }));
	if (matte.from) return linkedClips({ link: matte.from, clips: tracks.flatMap(during) });
	const own = tracks.findIndex(({ elements }) => elements.some(({ id }) => id === element.id));
	for (let index = own - 1; index >= 0; index--) {
		const above = during(tracks[index]);
		if (above.length > 0) return above;
	}
	return [];
}

export function linkMattes({ tracks }: { tracks: readonly MatteTrack[] }): MatteLinks {
	const cut = tracks.filter(({ hidden }) => !hidden).flatMap(({ elements }) => elements.filter((element) => compositingOf(element).matte && !isHidden(element)));
	if (cut.length === 0) return NONE;
	const stencilsOf = new Map<string, readonly string[]>();
	const reaches = (from: string, searched: string): boolean =>
		from === searched || (stencilsOf.get(from) ?? []).some((next) => reaches(next, searched));
	for (const element of cut) {
		// Two clips can't be each other's stencil: neither would be seen.
		const ids = stencilsFor({ element, tracks }).map(({ element: { id } }) => id).filter((id) => !reaches(id, element.id));
		if (ids.length > 0) stencilsOf.set(element.id, ids);
	}
	return { stencilsOf, stencils: new Set([...stencilsOf.values()].flat()) };
}
