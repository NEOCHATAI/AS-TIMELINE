// Which of a clip's masks do what at one moment.

import type { Effect } from "@/effects/types";
import { getMaskDefinition } from "@/masks";
import { type FilmedMoment, maskAt } from "./follow-path";
import type { BaseMaskParams, Mask } from "./types";

/** A pen mask that isn't closed yet, or a text mask without words, does nothing. */
const isReady = ({ type, params }: Mask) => getMaskDefinition(type).isActive?.(params) !== false;

/** The masks as they lie at a moment, without what only matters for finding that out. */
export function masksAt({ masks, moment }: { masks: readonly Mask[] | undefined; moment: FilmedMoment | null }): readonly Mask[] {
	if (!masks || masks.length === 0) return [];
	return masks.filter(isReady).map((mask) => (mask.path ? { ...maskAt({ mask, moment }), path: undefined } : mask));
}

/** The same mask with some of its settings changed. */
export const withParams = <TMask extends Mask>(mask: TMask, params: Partial<BaseMaskParams> | Record<string, number | string | boolean>): TMask => ({
	...mask,
	params: { ...mask.params, ...params },
});

export const cutsClip = ({ limits }: Mask) => limits === undefined;

/** The masks an effect stays inside of, or undefined when it covers the whole clip. */
export function masksOfEffect({ masks, effectId }: { masks: readonly Mask[]; effectId: Effect["id"] }): readonly Mask[] | undefined {
	const own = masks.filter(({ limits }) => limits === "all" || limits?.includes(effectId));
	return own.length > 0 ? own : undefined;
}

/** Whether the engine can cut by itself: one mask that only has a soft edge. */
export function isPlainMask({ mode, params: { expansion = 0, opacity = 1 } }: Mask): boolean {
	return mode !== "subtract" && expansion === 0 && opacity >= 1;
}
