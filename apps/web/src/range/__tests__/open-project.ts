import { EditorCore } from "@/core";
import type { MediaAsset } from "@/media/types";
import type { TProject } from "@/project/types";
import type { SceneTracks, TScene } from "@/timeline";
import { mediaTime, TICKS_PER_SECOND, ZERO_MEDIA_TIME } from "@/wasm";

export const at = (seconds: number) => mediaTime({ ticks: Math.round(seconds * TICKS_PER_SECOND) });
export const seconds = (time: number) => time / TICKS_PER_SECOND;

export const emptyTracks: SceneTracks = {
	overlay: [],
	main: { id: "main", name: "Main", type: "video", muted: false, hidden: false, elements: [] },
	audio: [],
};

/** The real editor with a small project open. Nothing is written to disk. */
export function openProject({
	tracks = emptyTracks,
	assets = [],
	...rest
}: { tracks?: SceneTracks; assets?: MediaAsset[] } & Partial<TScene> = {}): EditorCore {
	EditorCore.reset();
	const editor = EditorCore.getInstance();
	editor.save.stop();
	editor.save.pause();
	const date = new Date(0);
	const scene: TScene = { id: "scene", name: "Main", isMain: true, tracks, bookmarks: [], createdAt: date, updatedAt: date, ...rest };
	const project: TProject = {
		metadata: { id: "project", name: "Test", duration: ZERO_MEDIA_TIME, createdAt: date, updatedAt: date },
		scenes: [scene],
		currentSceneId: scene.id,
		settings: {
			fps: { numerator: 30, denominator: 1 },
			canvasSize: { width: 1920, height: 1080 },
			background: { type: "color", color: "#000000" },
		},
		version: 1,
	};
	editor.project.setActiveProject({ project });
	editor.media.setAssets({ assets });
	editor.scenes.initializeScenes({ scenes: [scene], currentSceneId: scene.id });
	return editor;
}
