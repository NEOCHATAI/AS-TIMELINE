import { create } from "zustand";
import type { MediaTime } from "@/wasm";

export interface Step {
	from: string;
	into: string;
	/** Where the playhead was when the inner timeline was opened. */
	time: MediaTime;
}

/** Which clips were opened to get to the timeline on screen. */
export const useTrailStore = create<{ steps: Step[] }>(() => ({ steps: [] }));
