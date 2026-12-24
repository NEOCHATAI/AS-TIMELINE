// Adds a controller: an invisible layer that several clips move with.

import type { ElementRef, GraphicElement, GraphicTrack, SceneTracks, TimelineElement } from "@/timeline";
import { buildGraphicElement } from "@/timeline/element-utils";
import { buildEmptyTrack } from "@/timeline/placement";
import { updateElementInSceneTracks } from "@/timeline/track-element-update";
import { generateUUID } from "@/utils/id";
import { mediaTime } from "@/wasm";
import { type ClipUpdate, findClip } from "./clips";
import { CONTROLLER_ID } from "./controller";
import { hasPlace } from "./matte";
import { nearestTime, planParent, rigOf, type Stage } from "./plan-parent";

/** Of the canvas's short side: large enough to grab, small enough to see past. */
const FRAME = 0.25;

const applyUpdates = ({ tracks, updates }: { tracks: SceneTracks; updates: readonly ClipUpdate[] }): SceneTracks =>
	updates.reduce(
		(next, { trackId, elementId, patch }) => updateElementInSceneTracks({ tracks: next, trackId, elementId, update: (element) => ({ ...element, ...patch }) as TimelineElement }),
		tracks,
	);

export function planController({ clipIds, time, ...stage }: Stage & { clipIds: readonly string[]; time: number }): { tracks: SceneTracks; controller: ElementRef } {
	const clips = clipIds.flatMap((id) => findClip({ tracks: stage.tracks, id })?.element ?? []).filter(hasPlace);
	if (clips.length === 0) throw new Error("Pick the clips that should move together first.");
	const start = Math.min(...clips.map(({ startTime }) => startTime));
	const end = Math.max(...clips.map(({ startTime, duration }) => startTime + duration));
	const rig = rigOf(stage);
	const places = clips.map((element) => rig.poseOf({ element, time: nearestTime({ element, time }) }).position);
	const middle = (read: (place: { x: number; y: number }) => number) => {
		const values = places.map(read);
		return Math.round((Math.min(...values) + Math.max(...values)) / 2);
	};
	const controller: GraphicElement = {
		...buildGraphicElement({
			definitionId: CONTROLLER_ID,
			name: "Controller",
			startTime: mediaTime({ ticks: start }),
			params: { "transform.positionX": middle(({ x }) => x), "transform.positionY": middle(({ y }) => y), "transform.scaleX": FRAME, "transform.scaleY": FRAME },
		}),
		id: generateUUID(),
		duration: mediaTime({ ticks: end - start }),
	};
	const track: GraphicTrack = { ...buildEmptyTrack({ id: generateUUID(), type: "graphic", name: "Controller" }), elements: [controller] };
	const tracks: SceneTracks = { ...stage.tracks, overlay: [track, ...stage.tracks.overlay] };
	const updates = planParent({ ...stage, tracks, clipIds: clips.map(({ id }) => id), parentId: controller.id, time });
	return { tracks: applyUpdates({ tracks, updates }), controller: { trackId: track.id, elementId: controller.id } };
}
