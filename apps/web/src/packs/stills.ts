// Ready-made small pictures of library and imported items, so opening a
// gallery with hundreds of them compiles no shaders at all.

import { effectsRegistry } from "@/effects/registry";
import { getTransition } from "@/transitions/definitions";
import { librarySprite } from "./catalog";

export const STILL_SIZE = 160;
export const STILL_COLUMNS = 10;

type Paint = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const images = new Map<string, HTMLImageElement>();
const listeners = new Set<() => void>();

/** Calls back each time another picture has loaded. Returns the way to stop. */
export function onStillsReady(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

function imageFor(url: string): HTMLImageElement {
	const known = images.get(url);
	if (known) return known;
	const image = new Image();
	image.onload = () => {
		for (const listener of listeners) listener();
	};
	image.src = url;
	images.set(url, image);
	return image;
}

/**
 * Draws the still of an item. "loading" means: wait for `onStillsReady`;
 * "none" means it has no still and has to be drawn live.
 */
export function drawStill({ context, type, size }: { context: Paint; type: string; size: number }): "drawn" | "loading" | "none" {
	const sprite = librarySprite(type);
	const own = sprite ? undefined : (effectsRegistry.has(type) ? effectsRegistry.get(type).pack : getTransition(type)?.pack)?.thumbnail;
	const url = sprite?.file ?? own;
	if (!url) return "none";
	const image = imageFor(url);
	if (!image.complete) return "loading";
	if (!image.naturalWidth) return "none";
	const index = sprite?.index ?? 0;
	const [x, y] = sprite ? [(index % STILL_COLUMNS) * STILL_SIZE, Math.floor(index / STILL_COLUMNS) * STILL_SIZE] : [0, 0];
	const side = sprite ? STILL_SIZE : image.naturalWidth;
	context.drawImage(image, x, y, side, side, 0, 0, size, size);
	return "drawn";
}
