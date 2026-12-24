// What changes on the timeline when clips are tied to another one, or let go.

import type { MediaAsset } from "@/media/types";
import type { Transform } from "@/rendering";
import type { ElementRef, SceneTracks, TimelineElement, VisualElement } from "@/timeline";
import { familyOf, linkedClips, linkTo, overlaps, type Placed } from "./clip-link";
import { type ClipUpdate, clipLabel, findClip, nameFamily, pictureTracks, placedClips } from "./clips";
import { hasPlace } from "./matte";
import { carry, invertMatrix, poseMatrix } from "./pose";
import { createRig, type Rig } from "./rig";
import { settle } from "./settle";
import { type ClipLink, compositingOf } from "./types";

export interface Stage {
	tracks: SceneTracks;
	canvas: { width: number; height: number };
	mediaAssets: readonly MediaAsset[];
	fps: number;
}

export const rigOf = ({ tracks, canvas, mediaAssets }: Omit<Stage, "fps">): Rig => createRig({ tracks: pictureTracks(tracks), canvas, mediaAssets });

/** The moment nearest to `time` at which the clip is there. */
export const nearestTime = ({ element: { startTime, duration }, time }: { element: TimelineElement; time: number }): number =>
	Math.min(startTime + duration, Math.max(startTime, time));

function movable({ tracks, id }: { tracks: SceneTracks; id: string }): Placed<VisualElement> {
	const clip = findClip({ tracks, id });
	if (!clip || !hasPlace(clip.element)) throw new Error("Pick a clip with a picture, text or a shape.");
	return { trackId: clip.trackId, element: clip.element };
}

/** Whether `from`, or anything it moves with, moves with `clip`. */
function hangsOn({ tracks, from, clip }: { tracks: SceneTracks; from: TimelineElement; clip: TimelineElement }): boolean {
	const clips = placedClips(tracks);
	const isIt = (element: TimelineElement) => element.id === clip.id || compositingOf(element).family === familyOf(clip);
	const seen = new Set<string>();
	const look = (element: TimelineElement): boolean => {
		if (isIt(element)) return true;
		if (seen.has(element.id)) return false;
		seen.add(element.id);
		const { parent } = compositingOf(element);
		return parent ? linkedClips({ link: parent.to, clips }).some((next) => look(next.element)) : false;
	};
	return look(from);
}

/** Takes a clip off the one it moves with, and leaves it where it is at `time`. */
export function letGo({ clip: { trackId, element }, rig, fps, time }: { clip: Placed<VisualElement>; rig: Rig; fps: number; time: number }): ClipUpdate {
	const by = rig.carriedBy(element)?.(nearestTime({ element, time }));
	return { trackId, elementId: element.id, patch: { ...(by ? settle({ element, by, fps }) : {}), parent: undefined } };
}

/** Ties clips to another one without moving them: they keep the place they have at `time`. */
export function planParent({
	clipIds,
	parentId,
	time,
	...stage
}: Stage & {
	clipIds: readonly string[];
	/** Null lets the clips go. */
	parentId: string | null;
	/** Ticks on the timeline. */
	time: number;
}): ClipUpdate[] {
	const { tracks, fps } = stage;
	const rig = rigOf(stage);
	const clips = clipIds.map((id) => movable({ tracks, id }));
	if (clips.length === 0) throw new Error("Pick a clip first.");
	if (parentId === null) return clips.filter(({ element }) => compositingOf(element).parent).map((clip) => letGo({ clip, rig, fps, time }));
	const parent = movable({ tracks, id: parentId });
	const to = linkTo(parent.element);
	const isTied = ({ element }: Placed<VisualElement>) => {
		const link = compositingOf(element).parent?.to;
		return link !== undefined && linkedClips({ link, clips: placedClips(tracks) }).some((piece) => piece.element.id === parentId);
	};
	// A clip that moves with another one of these comes along anyway.
	const comesAlong = ({ element }: Placed<VisualElement>) =>
		clips.some((other) => other.element.id !== element.id && hangsOn({ tracks, from: element, clip: other.element }));
	const ties = clips.filter((clip) => !isTied(clip) && !comesAlong(clip)).map((clip): ClipUpdate => {
		const { element } = clip;
		if (element.id === parentId) throw new Error("A clip can't move with itself.");
		if (!overlaps(element, parent.element)) throw new Error(`"${clipLabel(parent.element)}" isn't there at the same time as "${clipLabel(element)}". Move one of the two so they overlap.`);
		if (hangsOn({ tracks, from: parent.element, clip: element })) throw new Error(`"${clipLabel(parent.element)}" already moves with "${clipLabel(element)}". Let it go first.`);
		const rest = rig.poseOfLink({ link: to, time: nearestTime({ element, time }) });
		if (!rest || !invertMatrix(poseMatrix(rest))) throw new Error(`"${clipLabel(parent.element)}" has no size at this moment. Move the playhead to where you can see it.`);
		const free = letGo({ clip, rig, fps, time });
		return { ...free, patch: { ...free.patch, parent: { to, rest } } };
	});
	return ties.length > 0 ? [...nameFamily(parent), ...ties] : [];
}

/** The clips that move with a clip. */
export function movedBy({ tracks, clipId }: { tracks: SceneTracks; clipId: string }): Placed<VisualElement>[] {
	const clips = placedClips(tracks);
	return clips
		.filter((clip): clip is Placed<VisualElement> => hasPlace(clip.element))
		.filter(({ element }) => {
			const { parent } = compositingOf(element);
			return parent !== undefined && linkedClips({ link: parent.to, clips }).some((piece) => piece.element.id === clipId);
		});
}

/** Leaves out the clips that move along with another one of them: moving both would move those twice. */
export function leadersOf({ tracks, clips }: { tracks: SceneTracks; clips: readonly ElementRef[] }): ElementRef[] {
	const chosen = clips.flatMap(({ elementId }) => findClip({ tracks, id: elementId }) ?? []);
	const isLed = (id: string) => {
		const own = chosen.find(({ element }) => element.id === id)?.element;
		return own !== undefined && chosen.some(({ element }) => element.id !== id && familyOf(element) !== familyOf(own) && hangsOn({ tracks, from: own, clip: element }));
	};
	return clips.filter(({ elementId }) => !isLed(elementId));
}

/** Where a clip is seen when its own settings put it at `pose`. */
export function shownPose({ element, pose, time, ...stage }: Omit<Stage, "fps"> & { element: TimelineElement; pose: Transform; time: number }): Transform {
	const by = rigOf(stage).carriedBy(element)?.(time);
	return by ? carry({ by, pose }) : pose;
}

export const isLinked = ({ link, tracks }: { link: ClipLink; tracks: SceneTracks }): boolean =>
	placedClips(tracks).some(({ element }) => element.id === link.id || compositingOf(element).family === link.family);
