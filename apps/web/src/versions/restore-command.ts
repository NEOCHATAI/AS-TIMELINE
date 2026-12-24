import { Command, type CommandResult, createElementSelectionResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import type { TProjectSettings } from "@/project/types";
import type { TScene } from "@/timeline";

interface Contents {
	scenes: TScene[];
	currentSceneId: string;
	settings: TProjectSettings;
}

/** Swaps everything on the timelines, and the project settings, for another version. */
export class RestoreVersionCommand extends Command {
	readonly ignoresLocks = true;
	private before: Contents | null = null;

	constructor(private readonly version: Contents) {
		super();
	}

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		const { settings, currentSceneId } = editor.project.getActive();
		this.before = { scenes: editor.scenes.getScenes(), currentSceneId: editor.scenes.getActiveSceneOrNull()?.id ?? currentSceneId, settings };
		show(this.version);
		return createElementSelectionResult([]);
	}

	undo(): void {
		if (this.before) show(this.before);
	}
}

function show({ scenes, currentSceneId, settings }: Contents) {
	const editor = EditorCore.getInstance();
	const activeSceneId = scenes.some(({ id }) => id === currentSceneId) ? currentSceneId : (scenes.find(({ isMain }) => isMain) ?? scenes[0]).id;
	editor.project.setActiveProject({ project: { ...editor.project.getActive(), settings, currentSceneId: activeSceneId } });
	editor.scenes.setScenes({ scenes, activeSceneId });
	editor.save.markDirty();
	const end = editor.timeline.getTotalDuration();
	if (editor.playback.getCurrentTime() > end) editor.playback.seek({ time: end });
}
