// What the Color workspace is busy with. Not saved.

import { create } from "zustand";

interface GradingWork {
	/** The clip whose grey spot is about to be clicked. */
	pickingOn: string | null;
	/** 0 to 1 while pictures are looked at. */
	job: { kind: "auto" | "match"; share: number } | null;
	setPickingOn: (clipId: string | null) => void;
	setJob: (job: GradingWork["job"]) => void;
}

export const useGradingWork = create<GradingWork>()((set) => ({
	pickingOn: null,
	job: null,
	setPickingOn: (pickingOn) => set({ pickingOn }),
	setJob: (job) => set({ job }),
}));
