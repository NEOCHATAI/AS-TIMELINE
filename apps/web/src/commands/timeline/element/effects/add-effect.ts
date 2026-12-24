import { Command, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import { isVisualElement, updateElementInSceneTracks } from "@/timeline";
import type { SceneTracks, VisualElement } from "@/timeline";
import { buildDefaultEffectInstance } from "@/effects";
import type { Effect } from "@/effects/types";
import type { ParamValues } from "@/params";

export class AddClipEffectCommand extends Command {
	private savedState: SceneTracks | null = null;
	// Built once, so redo brings back the same effect id and settings.
	private readonly instance: Effect;
	private readonly trackId: string;
	private readonly elementId: string;

	constructor({
		trackId,
		elementId,
		effectType,
		params,
	}: {
		trackId: string;
		elementId: string;
		effectType: string;
		params?: ParamValues;
	}) {
		super();
		this.trackId = trackId;
		this.elementId = elementId;
		const instance = buildDefaultEffectInstance({ effectType });
		this.instance = {
			...instance,
			params: { ...instance.params, ...params },
		};
	}

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		this.savedState = editor.scenes.getActiveScene().tracks;

		const updatedTracks = updateElementInSceneTracks({
			tracks: this.savedState,
			trackId: this.trackId,
			elementId: this.elementId,
			elementPredicate: isVisualElement,
			update: (element) => ({
				...(element as VisualElement),
				effects: [...((element as VisualElement).effects ?? []), this.instance],
			}),
		});

		editor.timeline.updateTracks(updatedTracks);
		return undefined;
	}

	undo(): void {
		if (this.savedState) {
			const editor = EditorCore.getInstance();
			editor.timeline.updateTracks(this.savedState);
		}
	}

	getEffectId(): string | null {
		return this.instance.id;
	}
}
