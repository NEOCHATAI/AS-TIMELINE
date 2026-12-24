import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { GradeStep } from "./presets";

export interface SavedGrade {
	id: string;
	name: string;
	steps: GradeStep[];
}

interface GradeStore {
	saved: SavedGrade[];
	copied: GradeStep[] | null;
	save: (grade: SavedGrade) => void;
	remove: (id: string) => void;
	copy: (steps: GradeStep[]) => void;
}

export const useGradeStore = create<GradeStore>()(
	persist(
		(set) => ({
			saved: [],
			copied: null,
			save: (grade) => set((state) => ({ saved: [...state.saved, grade] })),
			remove: (id) => set((state) => ({ saved: state.saved.filter((item) => item.id !== id) })),
			copy: (steps) => set({ copied: steps }),
		}),
		{ name: "as-timeline-grades", version: 1, partialize: ({ saved, copied }) => ({ saved, copied }) },
	),
);
