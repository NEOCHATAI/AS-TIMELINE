import { Command, type CommandResult } from "@/commands/base-command";
import { TRACK_VOLUME_MAX, TRACK_VOLUME_MIN } from "@/audio-fx/track-audio";
import { EditorCore } from "@/core";
import type { SceneTracks } from "@/timeline";
import { canTrackHaveAudio, updateTrackInSceneTracks } from "@/timeline";

export interface TrackAudioPatch {
	volumeDb?: number;
	/** -100 (left) to 100 (right). */
	pan?: number;
	solo?: boolean;
	muted?: boolean;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Mixer settings of one track. */
export class SetTrackAudioCommand extends Command {
	private savedState: SceneTracks | null = null;
	private readonly trackId: string;
	private readonly patch: TrackAudioPatch;

	constructor({ trackId, patch }: { trackId: string; patch: TrackAudioPatch }) {
		super();
		this.trackId = trackId;
		this.patch = {
			...patch,
			...(patch.volumeDb === undefined
				? {}
				: { volumeDb: clamp(patch.volumeDb, TRACK_VOLUME_MIN, TRACK_VOLUME_MAX) }),
			...(patch.pan === undefined ? {} : { pan: clamp(patch.pan, -100, 100) }),
		};
	}

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		this.savedState = editor.scenes.getActiveScene().tracks;
		editor.timeline.updateTracks(
			updateTrackInSceneTracks({
				tracks: this.savedState,
				trackId: this.trackId,
				update: (track) => (canTrackHaveAudio(track) ? { ...track, ...this.patch } : track),
			}),
		);
		return undefined;
	}

	undo(): void {
		if (this.savedState) EditorCore.getInstance().timeline.updateTracks(this.savedState);
	}
}

/** The master fader, saved with the scene. */
export class SetMasterVolumeCommand extends Command {
	private savedState: SceneTracks | null = null;
	private readonly volumeDb: number;

	constructor({ volumeDb }: { volumeDb: number }) {
		super();
		this.volumeDb = clamp(volumeDb, TRACK_VOLUME_MIN, TRACK_VOLUME_MAX);
	}

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		this.savedState = editor.scenes.getActiveScene().tracks;
		editor.timeline.updateTracks({
			...this.savedState,
			main: { ...this.savedState.main, masterVolumeDb: this.volumeDb },
		});
		return undefined;
	}

	undo(): void {
		if (this.savedState) EditorCore.getInstance().timeline.updateTracks(this.savedState);
	}
}
