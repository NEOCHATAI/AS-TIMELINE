import { create } from "zustand";

interface ReframeWork {
	/** 0 to 1 while a timeline is being reframed. */
	share: number | null;
	setShare: (share: number | null) => void;
}

export const useReframeWork = create<ReframeWork>()((set) => ({ share: null, setShare: (share) => set({ share }) }));
