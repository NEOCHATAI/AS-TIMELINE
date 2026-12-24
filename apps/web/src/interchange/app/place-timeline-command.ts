import { Command, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import type { TProjectSettings } from "@/project/types";
import type { TScene } from "@/timeline";

interface Snapshot {
	scenes: TScene[];
	sceneId: string;
	settings: TProjectSettings;
}

/** Puts an imported timeline in the project, scene and settings in one undo step. */
export class PlaceTimelineCommand extends Command {
	private before: Snapshot;

	constructor(private after: Snapshot) {
		super();
		const editor = EditorCore.getInstance();
		this.before = {
			scenes: editor.scenes.getScenes(),
			sceneId: editor.scenes.getActiveScene().id,
			settings: editor.project.getActive().settings,
		};
	}

	execute(): CommandResult | undefined {
		this.show(this.after);
		return {
			selection: {
				selectedElements: [],
				selectedKeyframes: [],
				keyframeSelectionAnchor: null,
				selectedMaskPoints: null,
			},
		};
	}

	undo(): void {
		this.show(this.before);
	}

	private show({ scenes, sceneId, settings }: Snapshot): void {
		const editor = EditorCore.getInstance();
		const project = editor.project.getActive();
		editor.project.setActiveProject({
			project: { ...project, settings, currentSceneId: sceneId },
		});
		editor.scenes.setScenes({ scenes, activeSceneId: sceneId });
		// Sound and previews listen to the timeline, not to the list of scenes.
		editor.timeline.updateTracks(editor.scenes.getActiveScene().tracks);
		editor.save.markDirty();
	}
}
