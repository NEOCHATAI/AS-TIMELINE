import { create } from "zustand";
import type { Marks } from "@/range/marks";

interface SourceViewerState {
	assetId: string | null;
	/** What was marked in each file. Kept until the app closes, so going back to a file finds it. */
	marks: Readonly<Record<string, Marks>>;
	show: (assetId: string | null) => void;
	setMarks: (args: { assetId: string; marks: Marks }) => void;
}

export const useSourceViewer = create<SourceViewerState>()((set) => ({
	assetId: null,
	marks: {},
	show: (assetId) => set({ assetId }),
	setMarks: ({ assetId, marks }) => set((state) => ({ marks: { ...state.marks, [assetId]: marks } })),
}));
