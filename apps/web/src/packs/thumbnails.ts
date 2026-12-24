// Gallery pictures. At rest they come from ready-made stills; while the
// pointer is over a tile the real shader runs, once it has compiled.

import { effectPreviewService } from "@/services/renderer/effect-preview";
import { getTransition } from "@/transitions/definitions";
import { drawTransitionPreview, onTransitionSamplesReady } from "@/transitions/preview";
import { onStillsReady } from "./stills";

/**
 * Draws a transition between two sample pictures. Leave `progress` out for the
 * still; pass 0..1 to play it.
 */
export function drawTransitionThumbnail({ canvas, type, progress }: { canvas: HTMLCanvasElement; type: string; progress?: number }): void {
	const definition = getTransition(type);
	const context = canvas.getContext("2d");
	if (definition && context) drawTransitionPreview({ context, definition, progress: progress ?? "still" });
}

/** Draws an effect on a sample photo. Pass `seconds` to play it. */
export function drawEffectThumbnail({ canvas, type, seconds }: { canvas: HTMLCanvasElement; type: string; seconds?: number }): void {
	effectPreviewService.renderPreview({ effectType: type, params: {}, targetCanvas: canvas, seconds });
}

/** Calls back when stills should be drawn again because a picture arrived. */
export function onThumbnailsReady(listener: () => void): () => void {
	const stops = [
		onStillsReady(listener),
		onTransitionSamplesReady(listener),
		effectPreviewService.onPreviewImageReady({ callback: listener }),
	];
	return () => {
		for (const stop of stops) stop();
	};
}
