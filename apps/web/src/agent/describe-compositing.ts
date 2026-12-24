import { isController } from "@/compositing/controller";
import { linkedClips } from "@/compositing/clip-link";
import { pictureTracks, placedClips } from "@/compositing/clips";
import { stencilsFor } from "@/compositing/matte";
import { compositingOf } from "@/compositing/types";
import type { Mask } from "@/masks/types";
import type { SceneTracks, TimelineElement } from "@/timeline";

/** How a clip works together with others, and its masks. Empty for most clips. */
export function describeCompositing({ element, tracks }: { element: TimelineElement; tracks: SceneTracks }) {
	const { matte, parent, motionBlur } = compositingOf(element);
	const masks: readonly Mask[] = ("masks" in element && element.masks) || [];
	return {
		isController: isController(element) || undefined,
		shownInside: matte && { mode: matte.mode, elementIds: stencilsFor({ element, tracks: pictureTracks(tracks) }).map((stencil) => stencil.element.id) },
		movesWith: parent && linkedClips({ link: parent.to, clips: placedClips(tracks) }).map((leader) => leader.element.id),
		motionBlur,
		masks: masks.length > 0 ? masks.map(describeMask) : undefined,
	};
}

const describeMask = ({ id, type, mode = "add", limits, path, params }: Mask) => ({
	id,
	type,
	mode,
	use: limits ? "effects" : "cut",
	effectIds: Array.isArray(limits) ? limits : undefined,
	followsTarget: path !== undefined || undefined,
	// The points of a drawn shape say nothing in words.
	params: Object.fromEntries(Object.entries(params).filter(([, value]) => typeof value !== "object")),
});
