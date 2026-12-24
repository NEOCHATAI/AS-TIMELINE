import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AgentState } from "@/agent/host";
import type { ChatEntry } from "./types";

interface PanelState {
	isOpen: boolean;
	setIsOpen: (isOpen: boolean) => void;
	toggle: () => void;
}

export const useAssistantPanel = create<PanelState>()(
	persist(
		(set) => ({
			isOpen: false,
			setIsOpen: (isOpen) => set({ isOpen }),
			toggle: () => set(({ isOpen }) => ({ isOpen: !isOpen })),
		}),
		{ name: "as-timeline-assistant", version: 1 },
	),
);

interface ChatState {
	entries: ChatEntry[];
	/** What the desktop app knows about agents. Null in a plain browser. */
	agents: AgentState | null;
	/** Typed and not sent yet. Kept when the panel closes. */
	draft: string;
	setDraft: (draft: string) => void;
}

export const useChat = create<ChatState>()((set) => ({
	entries: [],
	agents: null,
	draft: "",
	setDraft: (draft) => set({ draft }),
}));
