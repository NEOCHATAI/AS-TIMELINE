// Runs a clip's effects, keeping those with masks inside them: the grade on a
// face, the blur on a number plate. The rest of the picture stays as it was.

import type { GpuEffectInstance } from "@/effects/types";
import type { Mask } from "@/masks/types";
import { createCanvasSurface, scratch } from "../canvas-utils";
import { drawMasks, inPicture, type MaskSpot } from "../compositor/mask-picture";
import { fxRenderer } from "./fx-renderer";

export interface PlacedEffect extends GpuEffectInstance {
	/** The masks it stays inside of, as they lie at this moment. */
	within?: readonly Mask[];
}

interface Size {
	width: number;
	height: number;
}

interface Run {
	within?: readonly Mask[];
	/** The same for effects that can run in one go. */
	key: string;
	effects: PlacedEffect[];
}

/** Effects next to each other that cover the same part, in their order. */
export function runsOf(effects: readonly PlacedEffect[]): Run[] {
	const runs: Run[] = [];
	for (const effect of effects) {
		const key = effect.within ? JSON.stringify(effect.within) : "";
		const last = runs.at(-1);
		if (last?.key === key) last.effects.push(effect);
		else runs.push({ within: effect.within, key, effects: [effect] });
	}
	return runs;
}

const spotKey = ({ width, height, box, density }: MaskSpot) => `${width}x${height}:${box.width.toFixed(1)}x${box.height.toFixed(1)}:${density}`;

/** Tells apart pictures whose masks come out differently because of the clip's size on the canvas. */
export function limitsKey({ effects, box, ...size }: Size & { effects: readonly PlacedEffect[]; box: Size }): string {
	return effects.some(({ within }) => within) ? `:${spotKey(inPicture({ ...size, box }))}` : "";
}

/** Returns the changed picture. It may be a canvas that is used again, so draw it somewhere first. */
export function runEffects({
	source,
	width,
	height,
	effects,
	box,
}: Size & {
	source: CanvasImageSource;
	effects: readonly PlacedEffect[];
	/** The clip's size on the canvas. */
	box: Size;
}): CanvasImageSource {
	const runs = runsOf(effects);
	let picture = source;
	for (const [index, run] of runs.entries()) {
		const changed = fxRenderer.apply({ source: picture, width, height, effects: run.effects });
		if (!run.within && index === runs.length - 1) return changed;
		// The one before is still read from, so the two take turns.
		const result = scratch({ name: `fx:${index % 2}`, width, height });
		result.drawImage(changed, 0, 0, width, height);
		if (run.within) {
			const spot = inPicture({ width, height, box });
			const inside = insideOf({ within: run.within, key: `${run.key}:${spotKey(spot)}`, spot });
			const rest = scratch({ name: "fx:rest", width, height });
			rest.drawImage(picture, 0, 0, width, height);
			rest.globalCompositeOperation = "destination-out";
			rest.drawImage(inside, 0, 0, width, height);
			result.globalCompositeOperation = "destination-in";
			result.drawImage(inside, 0, 0, width, height);
			// Both have given up their share, so together they are whole again.
			result.globalCompositeOperation = "lighter";
			result.drawImage(rest.canvas, 0, 0);
		}
		picture = result.canvas;
	}
	return picture;
}

const KEEP = 4;
const drawn = new Map<string, OffscreenCanvas>();

/** The part of the picture inside the masks. Kept, as most masks stay where they are while the video plays. */
function insideOf({ within, key, spot }: { within: readonly Mask[]; key: string; spot: MaskSpot }): OffscreenCanvas {
	const known = drawn.get(key);
	drawn.delete(key);
	if (known) {
		drawn.set(key, known);
		return known;
	}
	const { canvas, context } = createCanvasSurface(spot);
	drawMasks({ context, masks: within, spot });
	drawn.set(key, canvas);
	if (drawn.size > KEEP) drawn.delete(drawn.keys().next().value as string);
	return canvas;
}
