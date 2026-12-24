import { Command, type CommandResult, createElementSelectionResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import type { SceneTracks, TimelineTrack } from "@/timeline";

export class SetTrackLockCommand extends Command {
	private savedState: SceneTracks | null = null;
	private readonly trackId: string;
	private readonly isLocked: boolean;

	constructor({ trackId, isLocked }: { trackId: string; isLocked: boolean }) {
		super();
		this.trackId = trackId;
		this.isLocked = isLocked;
	}

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		this.savedState = editor.scenes.getActiveScene().tracks;
		const { overlay, main, audio } = this.savedState;
		const change = <TTrack extends TimelineTrack>(track: TTrack): TTrack =>
			track.id === this.trackId ? { ...track, locked: this.isLocked } : track;
		editor.timeline.updateTracks({ overlay: overlay.map(change), main: change(main), audio: audio.map(change) });
		if (!this.isLocked) return undefined;
		const selected = editor.selection.getSelectedElements();
		const rest = selected.filter(({ trackId }) => trackId !== this.trackId);
		return rest.length < selected.length ? createElementSelectionResult(rest) : undefined;
	}

	undo(): void {
		if (this.savedState) EditorCore.getInstance().timeline.updateTracks(this.savedState);
	}
}