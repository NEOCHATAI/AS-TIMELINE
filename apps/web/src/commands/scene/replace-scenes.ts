import { Command, createElementSelectionResult, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import type { ElementRef, TScene } from "@/timeline";

/** For edits that reach over more than one scene. */
export class ReplaceScenesCommand extends Command {
	private readonly before: TScene[];
	private readonly after: TScene[];
	private readonly selected: ElementRef[];

	constructor({ before, after, selected }: { before: TScene[]; after: TScene[]; selected: ElementRef[] }) {
		super();
		this.before = before;
		this.after = after;
		this.selected = selected;
	}

	execute(): CommandResult | undefined {
		EditorCore.getInstance().scenes.setScenes({ scenes: this.after });
		return createElementSelectionResult(this.selected);
	}

	undo(): void {
		EditorCore.getInstance().scenes.setScenes({ scenes: this.before });
	}
}
