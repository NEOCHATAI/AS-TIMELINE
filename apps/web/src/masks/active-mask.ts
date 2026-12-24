// Which of a clip's masks the handles in the preview belong to.

import { create } from "zustand";
import type { SelectedMaskPointSelection } from "@/selection/editor-selection";
import type { Mask } from "./types";

interface ActiveMaskState {
	/** By clip. */
	chosen: Record<string, string>;
	choose: (args: { clipId: string; maskId: string }) => void;
}

export const useActiveMask = create<ActiveMaskState>()((set) => ({
	chosen: {},
	choose: ({ clipId, maskId }) => set(({ chosen }) => (chosen[clipId] === maskId ? {} : { chosen: { ...chosen, [clipId]: maskId } })),
}));

/** Points that are picked decide it, then the mask that was used last, then the first one. */
export function activeMaskOf({
	clipId,
	masks,
	chosen,
	points,
}: {
	clipId: string;
	masks: readonly Mask[];
	chosen: ActiveMaskState["chosen"];
	points: SelectedMaskPointSelection | null;
}): Mask | null {
	const byId = (id: string | undefined) => masks.find((mask) => mask.id === id);
	return (points?.elementId === clipId ? byId(points.maskId) : undefined) ?? byId(chosen[clipId]) ?? masks[0] ?? null;
}
