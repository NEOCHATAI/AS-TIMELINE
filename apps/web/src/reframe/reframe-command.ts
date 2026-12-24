import { Command, type CommandResult, createElementSelectionResult } from "@/commands/base-command";
import { DEFAULT_CANVAS_PRESETS } from "@/canvas/sizes";
import { EditorCore } from "@/core";
import type { TCanvasSize, TProjectSettings } from "@/project/types";
import type { TScene } from "@/timeline";
import { rememberCanvas, type SceneWithCanvas } from "./scene-canvas";

type CanvasSettings = Pick<TProjectSettings, "canvasSize" | "canvasSizeMode" | "lastCustomCanvasSize">;

/** Adds a timeline with a canvas of its own and shows it. One step to undo. */
export class AddReframedCommand extends Command {
	/** It adds clips to a new timeline, so the padlocks of the old one don't matter. */
	readonly ignoresLocks = true;
	private before: { scenes: TScene[]; sceneId: string; settings: CanvasSettings } | null = null;

	constructor(private readonly added: { scene: TScene; inner: readonly TScene[]; canvas: TCanvasSize }) {
		super();
	}

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		const { canvasSize, canvasSizeMode, lastCustomCanvasSize } = editor.project.getActive().settings;
		const scenes = editor.scenes.getScenes();
		this.before = { scenes, sceneId: editor.scenes.getActiveScene().id, settings: { canvasSize, canvasSizeMode, lastCustomCanvasSize } };
		const { scene, inner, canvas } = this.added;
		const added = [scene, ...inner].map((one): SceneWithCanvas => ({ ...one, canvasSize: canvas }));
		const isPreset = DEFAULT_CANVAS_PRESETS.some(({ width, height }) => width === canvas.width && height === canvas.height);
		show({
			scenes: [...rememberCanvas({ scenes, canvas: canvasSize }), ...added],
			sceneId: scene.id,
			settings: isPreset ? { canvasSize: canvas, canvasSizeMode: "preset" } : { canvasSize: canvas, canvasSizeMode: "custom", lastCustomCanvasSize: canvas },
		});
		return createElementSelectionResult([]);
	}

	undo(): void {
		if (this.before) show(this.before);
	}
}

function show({ scenes, sceneId, settings }: { scenes: TScene[]; sceneId: string; settings: CanvasSettings }): void {
	const editor = EditorCore.getInstance();
	editor.scenes.setScenes({ scenes, activeSceneId: sceneId });
	const project = editor.project.getActive();
	editor.project.setActiveProject({ project: { ...project, currentSceneId: sceneId, settings: { ...project.settings, ...settings } } });
	editor.save.markDirty();
}
