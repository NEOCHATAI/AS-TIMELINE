import { create } from "zustand";
import { persist } from "zustand/middleware";
import { usePropertiesStore } from "@/components/editor/panels/properties/stores/properties-store";

/** Edit is the everyday layout; the others bring their own tools to the front. */
export const WORKSPACES = ["edit", "color", "audio"] as const;
export type Workspace = (typeof WORKSPACES)[number];

/** The inspector follows: in the Audio workspace a clip opens on its sound. */
function showSoundControls() {
	const { setActiveTab } = usePropertiesStore.getState();
	for (const elementType of ["video", "audio"]) setActiveTab({ elementType, tabId: "audio" });
}

interface WorkspaceState {
	workspace: Workspace;
	setWorkspace: (workspace: Workspace) => void;
}

export const useWorkspaceStore = create<WorkspaceState>()(
	persist(
		(set) => ({
			workspace: "edit",
			setWorkspace: (workspace) => {
				if (workspace === "audio") showSoundControls();
				set({ workspace });
			},
		}),
		{ name: "as-timeline-workspace", version: 1 },
	),
);
