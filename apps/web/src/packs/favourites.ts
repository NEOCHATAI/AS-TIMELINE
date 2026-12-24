import { create } from "zustand";
import { persist } from "zustand/middleware";

/** Effects and transitions people keep at hand. Remembered on this computer. */
export const useFavourites = create<{ types: string[]; toggle: (type: string) => void }>()(
	persist(
		(set) => ({
			types: [],
			toggle: (type) => set(({ types }) => ({ types: types.includes(type) ? types.filter((item) => item !== type) : [...types, type] })),
		}),
		{ name: "as-timeline-favourites" },
	),
);
