import type { SceneTracks, TrackType } from "@/timeline";
import { getTrackTypeForElementType } from "@/timeline/placement/compatibility";
import { canPlaceTimeSpansOnTrack } from "@/timeline/placement/overlap";
import type { GroupMember, GroupMoveResult, MoveGroup } from "./types";
import {
	getDisplayTracks,
	getTrackPlacementByDisplayIndex,
	getTrackPlacementById,
	type TrackPlacement,
} from "./track-placement";
import {
	addMediaTime,
	maxMediaTime,
	type MediaTime,
	subMediaTime,
	ZERO_MEDIA_TIME,
} from "@/wasm";

type GroupMoveTarget =
	| {
			kind: "existingTrack";
			anchorTargetTrackId: string;
	  }
	| {
			kind: "newTracks";
			anchorInsertIndex: number;
	  };

/** The clips of a group that are on one track. They stay together, wherever they go. */
interface Lane {
	trackId: string;
	trackType: TrackType;
	displayIndex: number;
	members: GroupMember[];
}

/**
 * Where the clips of a group go when one of them, the anchor, is dropped.
 * Clips on the same kind of track as the anchor move up and down with it; the
 * others, like the sound of a video, only move in time. Whatever finds no room
 * gets a new track. Null when the anchor itself can't be there.
 */
export function resolveGroupMove({
	group,
	tracks,
	anchorStartTime,
	target,
	newTrackIds,
}: {
	group: MoveGroup;
	tracks: SceneTracks;
	anchorStartTime: MediaTime;
	target: GroupMoveTarget;
	/** One for every clip is always enough. */
	newTrackIds: readonly string[];
}): GroupMoveResult | null {
	const lanes = buildLanes({ group });
	const anchorLane = lanes.find((lane) => lane.trackId === group.anchor.trackId);
	if (!anchorLane || newTrackIds.length < lanes.length) {
		return null;
	}

	const homes =
		target.kind === "existingTrack"
			? findHomes({ lanes, anchorLane, tracks, anchorTargetTrackId: target.anchorTargetTrackId })
			: ownTracksOfOthers({ lanes, anchorLane });
	if (!homes) {
		return null;
	}

	const startTime = clampAnchorStartTime({ group, lanes, homes, tracks, anchorStartTime });
	const movingElementIds = new Set(group.members.map((member) => member.elementId));
	const displayTracks = getDisplayTracks({ tracks });
	// New tracks by the place in the list they go in front of.
	const newTracks: { lane: Lane; before: number }[] = [];

	if (target.kind === "newTracks") {
		const block = lanes.filter((lane) => !homes.has(lane));
		const first = target.anchorInsertIndex - block.indexOf(anchorLane);
		const before =
			anchorLane.trackType === "audio"
				? clampAudioInsertIndex({ tracks, insertIndex: first })
				: Math.max(0, Math.min(first, tracks.overlay.length));
		newTracks.push(...block.map((lane) => ({ lane, before })));
	}
	for (const [lane, trackId] of homes) {
		const home = displayTracks.findIndex((track) => track.id === trackId);
		if (home >= 0 && hasRoom({ lane, track: displayTracks[home], startTime, movingElementIds })) {
			continue;
		}
		if (lane === anchorLane) {
			return null;
		}
		homes.delete(lane);
		// Sound goes under the track it had to leave, everything else on top of it.
		newTracks.push({ lane, before: lane.trackType === "audio" ? home + 1 : Math.min(home, tracks.overlay.length) });
	}

	const newIds = new Map(newTracks.map(({ lane }) => [lane, newTrackIds[lanes.indexOf(lane)]]));
	const moves = lanes.flatMap((lane) =>
		lane.members.map((member) => ({
			sourceTrackId: member.trackId,
			targetTrackId: homes.get(lane) ?? newIds.get(lane) ?? member.trackId,
			elementId: member.elementId,
			newStartTime: addMediaTime({ a: startTime, b: member.timeOffset }),
		})),
	);

	return {
		moves,
		createTracks: newTracks
			.toSorted((a, b) => a.before - b.before || a.lane.displayIndex - b.lane.displayIndex)
			// Each one that is put in moves the rest down.
			.map(({ lane, before }, added) => ({
				id: newTrackIds[lanes.indexOf(lane)],
				type: lane.trackType,
				index: before + added,
			})),
		targetSelection: moves.map(({ elementId, targetTrackId }) => ({
			trackId: targetTrackId,
			elementId,
		})),
	};
}

function buildLanes({ group }: { group: MoveGroup }): Lane[] {
	const lanes = new Map<string, Lane>();
	for (const member of group.members) {
		const lane = lanes.get(member.trackId);
		if (lane) {
			lane.members.push(member);
			continue;
		}
		lanes.set(member.trackId, {
			trackId: member.trackId,
			trackType: getTrackTypeForElementType({ elementType: member.elementType }),
			displayIndex: member.displayIndex,
			members: [member],
		});
	}
	return [...lanes.values()].sort((a, b) => a.displayIndex - b.displayIndex);
}

function ownTracksOfOthers({ lanes, anchorLane }: { lanes: Lane[]; anchorLane: Lane }): Map<Lane, string> {
	return new Map(lanes.flatMap((lane) => (lane.trackType === anchorLane.trackType ? [] : [[lane, lane.trackId] as const])));
}

/** The track for each lane when the anchor goes to one that exists, or null when there are not enough. */
function findHomes({
	lanes,
	anchorLane,
	tracks,
	anchorTargetTrackId,
}: {
	lanes: Lane[];
	anchorLane: Lane;
	tracks: SceneTracks;
	anchorTargetTrackId: string;
}): Map<Lane, string> | null {
	if (anchorTargetTrackId === anchorLane.trackId) {
		return new Map(lanes.map((lane) => [lane, lane.trackId]));
	}
	const target = getTrackPlacementById({ tracks, trackId: anchorTargetTrackId });
	if (!target) {
		return null;
	}

	const homes = ownTracksOfOthers({ lanes, anchorLane }).set(anchorLane, target.trackId);
	const together = lanes.filter((lane) => lane.trackType === anchorLane.trackType);
	const anchorIndex = together.indexOf(anchorLane);
	const spread = (others: Lane[], step: -1 | 1): boolean => {
		let from = target.displayIndex;
		for (const lane of others) {
			const home = findTrackOfType({ tracks, trackType: lane.trackType, from: from + step, step });
			if (!home) {
				return false;
			}
			homes.set(lane, home.trackId);
			from = home.displayIndex;
		}
		return true;
	};
	const hasTracks = spread(together.slice(0, anchorIndex).reverse(), -1) && spread(together.slice(anchorIndex + 1), 1);
	return hasTracks ? homes : null;
}

function findTrackOfType({
	tracks,
	trackType,
	from,
	step,
}: {
	tracks: SceneTracks;
	trackType: TrackType;
	from: number;
	step: -1 | 1;
}): TrackPlacement | null {
	for (let displayIndex = from; ; displayIndex += step) {
		const placement = getTrackPlacementByDisplayIndex({ tracks, displayIndex });
		if (!placement || placement.trackType === trackType) {
			return placement;
		}
	}
}

function clampAudioInsertIndex({
	tracks,
	insertIndex,
}: {
	tracks: SceneTracks;
	insertIndex: number;
}): number {
	const minimumAudioInsertIndex = tracks.overlay.length + 1;
	return Math.max(
		minimumAudioInsertIndex,
		Math.min(insertIndex, minimumAudioInsertIndex + tracks.audio.length),
	);
}

function clampAnchorStartTime({
	group,
	lanes,
	homes,
	tracks,
	anchorStartTime,
}: {
	group: MoveGroup;
	lanes: Lane[];
	homes: ReadonlyMap<Lane, string>;
	tracks: SceneTracks;
	anchorStartTime: MediaTime;
}): MediaTime {
	const startingAtZero = (members: readonly GroupMember[]): MediaTime =>
		members.reduce<MediaTime>(
			(latest, { timeOffset }) => maxMediaTime({ a: latest, b: subMediaTime({ a: ZERO_MEDIA_TIME, b: timeOffset }) }),
			ZERO_MEDIA_TIME,
		);
	const minimumAnchorStartTime = startingAtZero(group.members);
	const clampedAnchorStartTime = maxMediaTime({ a: anchorStartTime, b: minimumAnchorStartTime });

	const laneOnMainTrack = lanes.find((lane) => homes.get(lane) === tracks.main.id);
	if (!laneOnMainTrack) {
		return clampedAnchorStartTime;
	}

	// The main track always starts at the beginning, so its first clip does too.
	const firstOffset = laneOnMainTrack.members.reduce(
		(first, { timeOffset }) => (timeOffset < first ? timeOffset : first),
		laneOnMainTrack.members[0].timeOffset,
	);
	const movingElementIds = new Set(group.members.map((member) => member.elementId));
	const requestedMainStartTime = addMediaTime({ a: clampedAnchorStartTime, b: firstOffset });
	const isFirst = tracks.main.elements.every(
		(element) => movingElementIds.has(element.id) || requestedMainStartTime <= element.startTime,
	);
	return isFirst
		? maxMediaTime({
				a: minimumAnchorStartTime,
				b: subMediaTime({ a: ZERO_MEDIA_TIME, b: firstOffset }),
			})
		: clampedAnchorStartTime;
}

function hasRoom({
	lane,
	track,
	startTime,
	movingElementIds,
}: {
	lane: Lane;
	track: ReturnType<typeof getDisplayTracks>[number];
	startTime: MediaTime;
	movingElementIds: ReadonlySet<string>;
}): boolean {
	return (
		!track.locked &&
		canPlaceTimeSpansOnTrack({
			track: { elements: track.elements.filter((element) => !movingElementIds.has(element.id)) },
			timeSpans: lane.members.map(({ timeOffset, duration }) => ({
				startTime: addMediaTime({ a: startTime, b: timeOffset }),
				duration,
			})),
		})
	);
}