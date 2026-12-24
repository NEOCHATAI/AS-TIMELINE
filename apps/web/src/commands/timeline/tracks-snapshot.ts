import { Command, type CommandResult, createElementSelectionResult } from "@/commands/base-command";
import type { ElementRef, SceneTracks } from "@/timeline";
import { EditorCore } from "@/core";

export class TracksSnapshotCommand extends Command {
	constructor({
		before,
		after,
		selected,
	}: {
		before: SceneTracks;
		after: SceneTracks;
		/** The clips to select. Without it the selection stays as it is. */
		selected?: readonly ElementRef[];
	}) {
		super();
		this.before = before;
		this.after = after;
		this.selected = selected;
	}

	private before: SceneTracks;
	private after: SceneTracks;
	private selected: readonly ElementRef[] | undefined;

	execute(): CommandResult | undefined {
		EditorCore.getInstance().timeline.updateTracks(this.after);
		return this.selected && createElementSelectionResult([...this.selected]);
	}

	undo(): void {
		EditorCore.getInstance().timeline.updateTracks(this.before);
	}
}