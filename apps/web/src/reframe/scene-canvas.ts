// The canvas belongs to the project, but an upright copy of a wide timeline
// needs one of its own. So each timeline remembers its canvas, and showing it
// puts that back. Projects without such a copy never get the field.

import type { TCanvasSize } from "@/project/types";
import type { TScene } from "@/timeline";

export type SceneWithCanvas = TScene & {
	/** Missing: whatever the project has. */
	canvasSize?: TCanvasSize;
};

export const canvasOf = (scene: TScene | null | undefined): TCanvasSize | undefined => (scene as SceneWithCanvas | null | undefined)?.canvasSize;

/** Gives the timelines without a canvas of their own this one. */
export const rememberCanvas = ({ scenes, canvas }: { scenes: readonly TScene[]; canvas: TCanvasSize }): TScene[] =>
	scenes.map((scene): SceneWithCanvas => (canvasOf(scene) ? scene : { ...scene, canvasSize: canvas }));

/**
 * What changes when another timeline comes on screen: the one that leaves keeps
 * the canvas as it is now, and the canvas becomes that of the one that comes.
 * Null when there is nothing to do.
 */
export function switchCanvas({
	scenes,
	leaving,
	coming,
	canvas,
}: {
	scenes: readonly TScene[];
	/** Ids. */
	leaving: string | undefined;
	coming: string;
	canvas: TCanvasSize;
}): { scenes: TScene[]; canvas: TCanvasSize } | null {
	if (leaving === coming || !scenes.some(canvasOf)) return null;
	const kept = scenes.map((scene): SceneWithCanvas => (scene.id === leaving && !isSame(canvasOf(scene), canvas) ? { ...scene, canvasSize: canvas } : scene));
	return { scenes: kept, canvas: canvasOf(kept.find(({ id }) => id === coming)) ?? canvas };
}

const isSame = (a: TCanvasSize | undefined, b: TCanvasSize) => a !== undefined && a.width === b.width && a.height === b.height;
