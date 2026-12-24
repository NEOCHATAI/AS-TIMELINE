import type { SceneTracks, TimelineTrack } from "@/timeline/types";

export const TRACK_VOLUME_MIN = -60;
export const TRACK_VOLUME_MAX = 12;

/** Mixer settings of one track. */
export interface TrackAudio {
	volumeDb: number;
	/** -100 to 100. */
	pan: number;
	solo: boolean;
	muted: boolean;
}

export function getTrackAudio(track: TimelineTrack): TrackAudio {
	if (track.type !== "video" && track.type !== "audio") {
		return { volumeDb: 0, pan: 0, solo: false, muted: false };
	}
	return {
		volumeDb: track.volumeDb ?? 0,
		pan: track.pan ?? 0,
		solo: track.solo ?? false,
		muted: track.muted,
	};
}

export function isTrackAudible({
	track,
	hasSolo,
}: {
	track: TimelineTrack;
	hasSolo: boolean;
}): boolean {
	const { muted, solo } = getTrackAudio(track);
	return !muted && (solo || !hasSolo);
}

/** The master fader is kept on the main track, the one track every scene has. */
export function getMasterVolumeDb(tracks: SceneTracks): number {
	return tracks.main.masterVolumeDb ?? 0;
}

/** Gain of a fader. All the way down is off, not just quiet. */
export function faderGain(volumeDb: number): number {
	return volumeDb <= TRACK_VOLUME_MIN ? 0 : 10 ** (volumeDb / 20);
}
