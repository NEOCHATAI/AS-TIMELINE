// What a clip keeps about how it is combined with other clips. Everything is
// optional: a clip without these fields is drawn as it always was.

import type { Transform } from "@/rendering";
import type { TimelineElement } from "@/timeline";

/**
 * Points at another clip. A cut leaves the second half with a new id, so the
 * halves are found again by the family name they share.
 */
export interface ClipLink {
	id: string;
	family: string;
}

/** What of the stencil counts: where it is, or how bright it is. */
export type MatteMode = "alpha" | "alpha-inverted" | "luma" | "luma-inverted";

export interface ClipMatte {
	mode: MatteMode;
	/** The stencil. Missing: whatever lies directly above. */
	from?: ClipLink;
}

/** The clip this one moves, grows and turns with. */
export interface ClipParent {
	to: ClipLink;
	/** How that clip lay when the two were tied together. What it does beyond this carries over. */
	rest: Transform;
}

export interface CompositingFields {
	/** Set on clips that others point at. */
	family?: string;
	parent?: ClipParent;
	/** Shows the clip only inside another one, which is then not seen itself. */
	matte?: ClipMatte;
	/** Blurs the clip along its way when it moves. */
	motionBlur?: boolean;
}

export type Composited<TElement extends TimelineElement = TimelineElement> = TElement & CompositingFields;

/** The same clip, with these fields in its type. */
export const compositingOf = <TElement extends TimelineElement>(element: TElement): Composited<TElement> => element;

export const withCompositing = <TElement extends TimelineElement>(element: TElement, fields: CompositingFields): Composited<TElement> => ({ ...element, ...fields });
