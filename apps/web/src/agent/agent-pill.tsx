"use client";

import { useEffect, useState } from "react";
import { useShortcutLabel } from "@/actions/use-shortcut-label";
import { useAssistantPanel, useChat } from "@/assistant/store";
import { cn } from "@/utils/ui";

const BUSY_WINDOW_MS = 2500;

/** Opens the chat, and shows which agent is connected and whether it is editing. */
export function AgentPill() {
	const state = useChat(({ agents }) => agents);
	const { isOpen, toggle } = useAssistantPanel();
	const key = useShortcutLabel("toggle-assistant");
	const [isEditing, setIsEditing] = useState(false);
	const lastAt = state?.lastAt ?? null;

	useEffect(() => {
		if (!lastAt || Date.now() - lastAt > BUSY_WINDOW_MS) return;
		setIsEditing(true);
		const timer = setTimeout(() => setIsEditing(false), BUSY_WINDOW_MS);
		return () => clearTimeout(timer);
	}, [lastAt]);

	if (!state) return null;

	const live = state.sessions.filter((session) => session.isLive);
	const latest = [...state.sessions].sort((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0))[0];
	const isBusy = state.enabled && (isEditing || state.chat.working !== null);
	const label = !state.enabled
		? "AI agent off"
		: isBusy
			? `${state.chat.working ?? latest?.name ?? "Agent"} is editing`
			: live.length > 0
				? live.length === 1 ? live[0].name : `${live.length} agents`
				: "AI agent";

	return (
		<button
			type="button"
			onClick={toggle}
			aria-pressed={isOpen}
			title={key ? `Edit by asking (${key})` : "Edit by asking"}
			className={cn(
				"press hover:bg-accent inline-flex h-8 cursor-pointer items-center gap-2 rounded-full px-3 text-[0.8rem] font-medium whitespace-nowrap",
				isOpen && "bg-accent",
			)}
			data-testid="agent-pill"
		>
			<span className={cn("agent-dot", !state.enabled && "is-off", state.enabled && live.length === 0 && !isBusy && "is-idle", isBusy && "is-busy")} />
			{label}
		</button>
	);
}
