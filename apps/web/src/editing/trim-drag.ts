// What dragging a clip does while Alt is held.

import type { GroupResizeResult } from "@/timeline/group-resize";
import { snapEdges } from "@/timeline/group-resize";
import type { SnapPoint } from "@/timeline/snapping";
import type { ElementRef, SceneTracks, TimelineElement } from "@/timeline/types";
import { type MediaTime, subMediaTime, ZERO_MEDIA_TIME } from "@/wasm";
import type { FrameRate } from "opencut-wasm";
import { endOf, findClips, hasFootage, neighboursOf } from "./clips";
import { inSync } from "./links";
import { planSlide, planSlip } from "./trim";

export type TrimTool = "slip" | "slide";

interface HeldKeys {
	altKey: boolean;
	ctrlKey: boolean;
	metaKey: boolean;
}

/** Alt slips, Alt with Ctrl (or Cmd) slides. A title or photo has nothing to slip, so it just moves. */
export function trimToolFor({ element, event }: { element: TimelineElement; event: HeldKeys }): TrimTool | null {
	const tool = heldTool(event);
	return tool === "slip" && !hasFootage(element) ? null : tool;
}

export function heldTool({ altKey, ctrlKey, metaKey }: HeldKeys): TrimTool | null {
	if (!altKey) return null;
	return ctrlKey || metaKey ? "slide" : "slip";
}

export function dragTrim({
	tool,
	clips,
	tracks,
	draggedTime,
	fps,
	snapping,
}: {
	tool: TrimTool;
	/** The clip under the mouse first, then what goes along with it. */
	clips: readonly ElementRef[];
	tracks: SceneTracks;
	/** How far the mouse went, on the timeline. */
	draggedTime: MediaTime;
	fps: FrameRate;
	/** Null to go exactly where the mouse is. */
	snapping: { playheadTime: MediaTime; zoomLevel: number } | null;
}): { plan: GroupResizeResult; snapPoint: SnapPoint | null } {
	if (tool === "slip") {
		// The picture goes along with the mouse, so dragging right brings in what came before.
		const deltaTime = subMediaTime({ a: ZERO_MEDIA_TIME, b: draggedTime });
		return { plan: planSlip({ tracks, clips: inSync({ tracks, clips }), deltaTime, fps }), snapPoint: null };
	}

	const found = findClips({ tracks, refs: clips });
	const snapped = snapping
		? snapEdges({
				...snapping,
				tracks,
				deltaTime: draggedTime,
				edgeTimes: found.flatMap(({ element }) => [element.startTime, endOf(element)]),
				excludeElementIds: new Set(
					found.flatMap((clip) => {
						const { before, after } = neighboursOf(clip);
						return [clip.element.id, ...(before ? [before.id] : []), ...(after ? [after.id] : [])];
					}),
				),
			})
		: { deltaTime: draggedTime, snapPoint: null };
	return { plan: planSlide({ tracks, clips, deltaTime: snapped.deltaTime, fps }), snapPoint: snapped.snapPoint };
}