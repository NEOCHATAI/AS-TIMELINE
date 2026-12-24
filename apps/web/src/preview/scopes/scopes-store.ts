import { create } from "zustand";
import { persist } from "zustand/middleware";

export type ScopeMode = "waveform" | "parade" | "vectorscope" | "histogram";

interface ScopesState {
	open: boolean;
	mode: ScopeMode;
	setOpen: (open: boolean) => void;
	toggle: () => void;
	setMode: (mode: ScopeMode) => void;
}

export const useScopesStore = create<ScopesState>()(
	persist(
		(set) => ({
			open: false,
			mode: "waveform",
			setOpen: (open) => set({ open }),
			toggle: () => set((state) => ({ open: !state.open })),
			setMode: (mode) => set({ mode }),
		}),
		{ name: "as-timeline-scopes", version: 1 },
	),
);
