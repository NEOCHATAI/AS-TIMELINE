import { create } from "zustand";

interface GifExport {
	/** From 0 to 1, or null when none is being made. */
	progress: number | null;
	stop: () => void;
	/** What was chosen last. */
	width: number;
	fps: number;
}

/** The GIF that is being made. Kept here because it goes on when its panel closes. */
export const useGifExport = create<GifExport>()(() => ({ progress: null, stop: () => {}, width: 480, fps: 15 }));
