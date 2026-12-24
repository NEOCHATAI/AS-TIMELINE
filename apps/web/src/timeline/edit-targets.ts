import type { ElementRef, SceneTracks, TimelineTrack } from "@/timeline/types";

function allTracks(tracks: SceneTracks): TimelineTrack[] {
	return [...tracks.overlay, tracks.main, ...tracks.audio];
}

/**
 * Which clips a split or "delete left/right" at the playhead applies to:
 * the selected ones under it, else the main track's, else whatever is there.
 * A selection somewhere else on the timeline never blocks the cut.
 */
export function splitTargets({
	tracks,
	selected,
	time,
}: {
	tracks: SceneTracks;
	selected: readonly ElementRef[];
	time: number;
}): ElementRef[] {
	const under = clipsAt({ tracks, time });
	const chosen = under.filter((ref) =>
		selected.some((item) => item.trackId === ref.trackId && item.elementId === ref.elementId),
	);
	if (chosen.length > 0) return chosen;
	const main = under.filter((ref) => ref.trackId === tracks.main.id);
	return main.length > 0 ? main : under;
}

/** Every clip the time falls strictly inside, but for those on locked tracks. */
export function clipsAt({ tracks, time }: { tracks: SceneTracks; time: number }): ElementRef[] {
	const open = allTracks(tracks).filter(({ locked }) => !locked);
	return open.flatMap((track) =>
		track.elements
			.filter((element) => time > element.startTime && time < element.startTime + element.duration)
			.map((element) => ({ trackId: track.id, elementId: element.id })),
	);
}

/** The nearest clip start or end before (-1) or after (1) the given time. */
export function adjacentCut({
	tracks,
	time,
	direction,
}: {
	tracks: SceneTracks;
	time: number;
	direction: -1 | 1;
}): number | null {
	const edges = allTracks(tracks).flatMap((track) =>
		track.elements.flatMap((element) => [element.startTime, element.startTime + element.duration]),
	);
	const ahead = [0, ...edges].filter((edge) => (direction === 1 ? edge > time : edge < time));
	if (ahead.length === 0) return null;
	return direction === 1 ? Math.min(...ahead) : Math.max(...ahead);
}
