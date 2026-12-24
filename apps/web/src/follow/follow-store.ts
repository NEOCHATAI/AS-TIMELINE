// What has been followed in this session, and the drawing of the box. Tracks
// are not saved: what they are used for (keyframes, the hidden area) is.

import { create } from "zustand";
import type { FractionBox } from "@/tracking/types";
import type { TargetTrack } from "@/tracking/track-target";

export interface FollowedTarget {
	mediaId: string;
	/** The box as it was drawn, in fractions of the filmed picture. */
	box: FractionBox;
	track: TargetTrack;
}

export type FollowWork = { clipId: string; kind: "steady" | "follow"; share: number };

interface FollowState {
	/** The clip a box is being drawn on. */
	drawingOn: string | null;
	targets: Record<string, FollowedTarget>;
	work: FollowWork | null;
	setDrawingOn: (clipId: string | null) => void;
	setTarget: (args: { clipId: string; target: FollowedTarget | null }) => void;
	setWork: (work: FollowWork | null) => void;
}

export const useFollowStore = create<FollowState>()((set) => ({
	drawingOn: null,
	targets: {},
	work: null,
	setDrawingOn: (drawingOn) => set({ drawingOn }),
	setTarget: ({ clipId, target }) =>
		set(({ targets }) => {
			const { [clipId]: _, ...others } = targets;
			return { targets: target ? { ...others, [clipId]: target } : others };
		}),
	setWork: (work) => set({ work }),
}));
