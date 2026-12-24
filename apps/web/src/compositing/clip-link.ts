import type { TimelineElement } from "@/timeline";
import { type ClipLink, compositingOf } from "./types";

export interface Placed<TElement extends TimelineElement = TimelineElement> {
	trackId: string;
	element: TElement;
}

type Span = Pick<TimelineElement, "startTime" | "duration">;

export const overlaps = (a: Span, b: Span): boolean => a.startTime < b.startTime + b.duration && b.startTime < a.startTime + a.duration;

/** The name a clip's halves will share once something points at it. */
export const familyOf = (element: TimelineElement): string => compositingOf(element).family ?? element.id;

export const linkTo = (element: TimelineElement): ClipLink => ({ id: element.id, family: familyOf(element) });

/**
 * The clip a link points at, in as many pieces as it was cut into, in order of
 * time. Where copies lie over each other the original counts, then its own track.
 */
export function linkedClips<TElement extends TimelineElement>({
	link,
	clips,
}: {
	link: ClipLink;
	clips: readonly Placed<TElement>[];
}): Placed<TElement>[] {
	const family = clips.filter(({ element }) => element.id === link.id || compositingOf(element).family === link.family);
	const original = family.find(({ element }) => element.id === link.id);
	const rank = ({ trackId, element }: Placed) => (element.id === link.id ? 0 : trackId === original?.trackId ? 1 : 2);
	const pieces: Placed<TElement>[] = [];
	for (const clip of family.toSorted((a, b) => rank(a) - rank(b))) {
		if (!pieces.some(({ element }) => overlaps(element, clip.element))) pieces.push(clip);
	}
	return pieces.sort((a, b) => a.element.startTime - b.element.startTime);
}
