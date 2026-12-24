// Adding and removing transitions, shared by the Transitions tab and agents.
// Both go through updateElements, so they undo like any other edit.

import type { EditorCore } from "@/core";
import type { ParamValues } from "@/params";
import type { TimelineElement, TimelineTrack } from "@/timeline";
import { mediaTimeFromSeconds } from "@/wasm";
import { findPreviousClip } from "./resolve";

export type TransitionEdge = "in" | "out";

export interface TransitionTarget {
	trackId: string;
	element: TimelineElement;
}

export function canHaveTransition(element: TimelineElement): boolean {
	return element.type !== "audio" && element.type !== "effect";
}

/** Sets a transition on each target, or removes it when type is null. */
export function applyTransition({
	editor,
	targets,
	edge,
	type,
	seconds,
	params,
}: {
	editor: EditorCore;
	targets: TransitionTarget[];
	edge: TransitionEdge;
	type: string | null;
	seconds: number;
	/** Settings for transitions that have any. */
	params?: ParamValues;
}): number {
	const key = edge === "in" ? "transitionIn" : "transitionOut";
	const value = type
		? { type, duration: mediaTimeFromSeconds({ seconds }), ...(params && { params }) }
		: undefined;
	const updates = targets
		.filter(({ element }) => canHaveTransition(element))
		.map(({ trackId, element }) => ({
			trackId,
			elementId: element.id,
			patch: { [key]: value } as Partial<TimelineElement>,
		}));
	editor.timeline.updateElements({ updates });
	return updates.length;
}

/** Every clip on a track that directly follows another one. */
export function findCuts(track: TimelineTrack): TransitionTarget[] {
	const clips = (track.elements as TimelineElement[]).filter(canHaveTransition);
	return clips
		.filter((clip) => findPreviousClip(clips, clip))
		.map((element) => ({ trackId: track.id, element }));
}
