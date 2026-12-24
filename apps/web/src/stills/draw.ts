import type { EditorCore } from "@/core";
import { CanvasRenderer } from "@/services/renderer/canvas-renderer";
import { buildScene } from "@/services/renderer/scene-builder";
import type { MediaTime } from "@/wasm";

export interface Picture {
	canvas: OffscreenCanvas;
	context: OffscreenCanvasRenderingContext2D;
}

/** Draws moments of the timeline the way a video export does: full quality, no light copies. */
export function openPictures({
	editor,
	size,
}: {
	editor: EditorCore;
	size: { width: number; height: number };
}): (time: MediaTime) => Promise<Picture> {
	const { canvasSize, background, fps } = editor.project.getActive().settings;
	const scene = buildScene({
		tracks: editor.scenes.getActiveScene().tracks,
		mediaAssets: editor.media.getAssets(),
		duration: editor.timeline.getTotalDuration(),
		canvasSize,
		background,
	});
	const renderer = new CanvasRenderer({ ...canvasSize, fps });
	const canvas = new OffscreenCanvas(size.width, size.height);
	const context = canvas.getContext("2d", { alpha: false });
	if (!context) throw new Error("There isn't enough memory for the picture. Close other programs and try again.");
	context.imageSmoothingQuality = "high";
	return async (time) => {
		await renderer.render({
			node: scene,
			time,
			present: (source) => context.drawImage(source, 0, 0, size.width, size.height),
		});
		return { canvas, context };
	};
}
