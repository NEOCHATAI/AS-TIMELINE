import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DEFAULT_EXPORT_SETTINGS, type ExportSettings } from "./settings";

/** Remembers the last export settings between sessions. */
export const useExportSettings = create<{
	settings: ExportSettings;
	set: (settings: ExportSettings) => void;
}>()(
	persist((set) => ({ settings: DEFAULT_EXPORT_SETTINGS, set: (settings) => set({ settings }) }), {
		name: "export-settings",
		version: 1,
	}),
);
