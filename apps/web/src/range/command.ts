import { Command, type CommandResult, createElementSelectionResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import type { ElementRef, TScene } from "@/timeline";

export type TimelineContent = Pick<TScene, "tracks" | "bookmarks">;

/** Replaces the clips and markers of the timeline on screen. */
export class ChangeTimelineCommand extends Command {
	private readonly before: TimelineContent;
	private readonly after: TimelineContent;
	private readonly selected: ElementRef[];

	constructor({ before, after, selected }: { before: TimelineContent; after: TimelineContent; selected: ElementRef[] }) {
		super();
		this.before = before;
		this.after = after;
		this.selected = selected;
	}

	execute(): CommandResult | undefined {
		apply(this.after);
		return createElementSelectionResult(this.selected);
	}

	undo(): void {
		apply(this.before);
	}
}

function apply({ tracks, bookmarks }: TimelineContent): void {
	const { scenes, timeline } = EditorCore.getInstance();
	const { id, bookmarks: current } = scenes.getActiveScene();
	if (bookmarks !== current) {
		scenes.setScenes({ scenes: scenes.getScenes().map((scene) => (scene.id === id ? { ...scene, bookmarks } : scene)) });
	}
	timeline.updateTracks(tracks);
}
