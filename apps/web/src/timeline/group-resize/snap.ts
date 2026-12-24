import type { SceneTracks } from "@/timeline";
import { getAnimationKeyframeSnapPointsForTimeline } from "@/timeline/animation-snap-points";
import { getElementEdgeSnapPoints } from "@/timeline/element-snap-source";
import { getPlayheadSnapPoints } from "@/timeline/playhead-snap-source";
import {
	buildTimelineSnapPoints,
	getTimelineSnapThresholdInTicks,
	resolveTimelineSnap,
	type SnapPoint,
} from "@/timeline/snapping";
import { addMediaTime, type MediaTime, subMediaTime } from "@/wasm";

/** Pulls a move of some edges to the nearest thing one of them comes close to. */
export function snapEdges({
	edgeTimes,
	deltaTime,
	tracks,
	excludeElementIds,
	playheadTime,
	zoomLevel,
}: {
	/** Where the edges are before the move. */
	edgeTimes: readonly MediaTime[];
	deltaTime: MediaTime;
	tracks: SceneTracks;
	excludeElementIds: Set<string>;
	playheadTime: MediaTime;
	zoomLevel: number;
}): { deltaTime: MediaTime; snapPoint: SnapPoint | null } {
	const snapPoints = buildTimelineSnapPoints({
		sources: [
			() => getElementEdgeSnapPoints({ tracks, excludeElementIds }),
			() => getPlayheadSnapPoints({ playheadTime }),
			() => getAnimationKeyframeSnapPointsForTimeline({ tracks, excludeElementIds }),
		],
	});
	const maxSnapDistance = getTimelineSnapThresholdInTicks({ zoomLevel });

	let closest: { deltaTime: MediaTime; snapPoint: SnapPoint | null } = { deltaTime, snapPoint: null };
	let closestDistance = Infinity;
	for (const edgeTime of edgeTimes) {
		const { snapPoint, snapDistance, snappedTime } = resolveTimelineSnap({
			targetTime: addMediaTime({ a: edgeTime, b: deltaTime }),
			snapPoints,
			maxSnapDistance,
		});
		if (!snapPoint || snapDistance >= closestDistance) continue;
		closestDistance = snapDistance;
		closest = { deltaTime: subMediaTime({ a: snappedTime, b: edgeTime }), snapPoint };
	}
	return closest;
}