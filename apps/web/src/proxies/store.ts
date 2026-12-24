import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ProxyMode } from "./choose";

interface ProxyState {
	mode: ProxyMode;
	/** The copy being made. */
	work: { mediaId: string; share: number } | null;
	/** How many are still to be made, with that one. */
	left: number;
	setMode: (mode: ProxyMode) => void;
}

export const useProxies = create<ProxyState>()(
	persist((set) => ({ mode: "off", work: null, left: 0, setMode: (mode) => set({ mode }) }), {
		name: "light-copies",
		partialize: ({ mode }) => ({ mode }),
	}),
);
