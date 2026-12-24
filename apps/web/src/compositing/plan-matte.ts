// What changes on the timeline when a clip is put inside another one.

import type { ElementRef, SceneTracks, TimelineElement } from "@/timeline";
import { linkTo, overlaps, type Placed } from "./clip-link";
import { type ClipUpdate, clipLabel, findClip, nameFamily, pictureTracks } from "./clips";
import { isController } from "./controller";
import { hasPicture, stencilsFor } from "./matte";
import { type ClipMatte, compositingOf, type MatteMode, withCompositing } from "./types";

export interface MatteChoice {
	mode: MatteMode;
	/** The clip to be shown in. Missing: whatever lies directly above. */
	stencilId?: string;
}

/** Whether `clip` is shown inside `searched`, or inside something that is. */
function isInside({ tracks, clip, searched }: { tracks: SceneTracks; clip: TimelineElement; searched: string }): boolean {
	const seen = new Set<string>();
	const look = (element: TimelineElement): boolean => {
		if (element.id === searched) return true;
		if (seen.has(element.id)) return false;
		seen.add(element.id);
		return stencilsFor({ element, tracks: pictureTracks(tracks) }).some((stencil) => look(stencil.element));
	};
	return look(clip);
}

function pictureClip({ tracks, id }: { tracks: SceneTracks; id: string }): Placed {
	const clip = findClip({ tracks, id });
	if (!clip || !hasPicture(clip.element)) throw new Error("Pick a clip with a picture, text or a shape.");
	return clip;
}

export function planMatte({ tracks, clipId, choice }: { tracks: SceneTracks; clipId: string; choice: MatteChoice | null }): ClipUpdate[] {
	const { trackId, element } = pictureClip({ tracks, id: clipId });
	if (!choice) return [{ trackId, elementId: clipId, patch: { matte: undefined } }];
	const { mode, stencilId } = choice;
	if (stencilId === clipId) throw new Error("A clip can't be shown inside itself.");
	const stencil = stencilId ? pictureClip({ tracks, id: stencilId }) : null;
	const matte: ClipMatte = stencil ? { mode, from: linkTo(stencil.element) } : { mode };
	const stencils = stencil ? [stencil] : stencilsFor({ element: withCompositing(element, { matte }), tracks: pictureTracks(tracks) });
	if (stencils.length === 0) throw new Error("Put a title, a shape or a picture on a track above this clip first.");
	if (stencil && !overlaps(stencil.element, element)) {
		throw new Error(`"${clipLabel(stencil.element)}" isn't there at the same time. Move one of the two so they overlap.`);
	}
	if (stencils.some((other) => isInside({ tracks, clip: other.element, searched: clipId }))) {
		throw new Error(`"${clipLabel(stencils[0].element)}" is itself shown inside this clip. Choose another one.`);
	}
	return [...(stencil ? nameFamily(stencil) : []), { trackId, elementId: clipId, patch: { matte } }];
}

const isVideoLike = ({ type }: TimelineElement) => type === "video" || type === "image";

/** Splits a selection into the one clip that gives the shape and the pictures that go inside it. */
export function sortForStencil({ tracks, clips }: { tracks: SceneTracks; clips: readonly ElementRef[] }): { stencil: Placed; pictures: Placed[] } | null {
	const chosen = clips.flatMap(({ elementId }) => findClip({ tracks, id: elementId }) ?? []);
	const pictures = chosen.filter(({ element }) => isVideoLike(element));
	const texts = chosen.filter(({ element }) => element.type === "text");
	const shapes = chosen.filter(({ element }) => (element.type === "graphic" && !isController(element)) || element.type === "sticker");
	const [stencil, ...more] = texts.length > 0 ? texts : shapes;
	return stencil && more.length === 0 && pictures.length > 0 ? { stencil, pictures } : null;
}

export function planVideoInsideText({ tracks, clips }: { tracks: SceneTracks; clips: readonly ElementRef[] }): ClipUpdate[] {
	const sorted = sortForStencil({ tracks, clips });
	if (!sorted) throw new Error("Pick one title and the video that goes inside it.");
	const { stencil, pictures } = sorted;
	const during = pictures.filter(({ element }) => overlaps(element, stencil.element));
	if (during.length === 0) throw new Error("Move the title over the video first, so both are there at the same time.");
	if (compositingOf(stencil.element).matte) throw new Error("The title is itself shown inside another clip. Switch that off first.");
	const matte: ClipMatte = { mode: "alpha", from: linkTo(stencil.element) };
	return [...nameFamily(stencil), ...during.map(({ trackId, element }) => ({ trackId, elementId: element.id, patch: { matte } }))];
}

/** The clips that are shown inside a clip, which is why it isn't seen itself. */
export function shownInside({ tracks, clipId }: { tracks: SceneTracks; clipId: string }): Placed[] {
	const layers = pictureTracks(tracks);
	return layers.flatMap(({ id, elements }) =>
		elements
			.filter((element) => compositingOf(element).matte && stencilsFor({ element, tracks: layers }).some((stencil) => stencil.element.id === clipId))
			.map((element) => ({ trackId: id, element })),
	);
}
