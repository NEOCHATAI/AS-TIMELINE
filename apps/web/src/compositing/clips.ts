// Small helpers for code that looks at a whole timeline.

import type { ElementRef, SceneTracks, TimelineElement } from "@/timeline";
import { familyOf, type Placed } from "./clip-link";
import type { MatteTrack } from "./matte";
import { type CompositingFields, compositingOf } from "./types";

/** One change to a clip. Several together are one step to undo. */
export interface ClipUpdate extends ElementRef {
	patch: Partial<TimelineElement> & CompositingFields;
}

/** The tracks with a picture, from the top one down. */
export const pictureTracks = ({ overlay, main }: SceneTracks): MatteTrack[] => [...overlay, main];

export const placedClips = (tracks: SceneTracks): Placed[] =>
	pictureTracks(tracks).flatMap(({ id, elements }) => elements.map((element) => ({ trackId: id, element })));

export function findClip({ tracks, id }: { tracks: SceneTracks; id: string }): Placed | null {
	return placedClips(tracks).find(({ element }) => element.id === id) ?? null;
}

/** Before something points at a clip: the name its halves share once it is cut. */
export const nameFamily = ({ trackId, element }: Placed): ClipUpdate[] =>
	compositingOf(element).family ? [] : [{ trackId, elementId: element.id, patch: { family: familyOf(element) } }];

/** What a clip is called in lists. A title is known by its words. */
export function clipLabel(element: TimelineElement): string {
	const words = element.type === "text" ? String(element.params.content ?? "").replace(/\s+/g, " ").trim() : "";
	return words || element.name;
}
