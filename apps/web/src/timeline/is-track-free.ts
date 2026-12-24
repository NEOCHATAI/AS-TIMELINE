import type { CreateTimelineElement, SceneTracks } from "@/timeline";
import { isLocked } from "@/range/cut-range";
import { canElementGoOnTrack } from "./placement";
import { findTrackInSceneTracks } from "./track-element-update";

/** Whether a new clip fits on that track: the right kind, not locked, and nothing in its way. */
export function isTrackFree({ tracks, trackId, element }: { tracks: SceneTracks; trackId: string; element: CreateTimelineElement }): boolean {
	const track = findTrackInSceneTracks({ tracks, trackId });
	if (!track || isLocked(track) || !canElementGoOnTrack({ elementType: element.type, trackType: track.type })) return false;
	const start = element.startTime;
	const end = start + element.duration;
	return track.elements.every((other) => other.startTime + other.duration <= start || other.startTime >= end);
}
