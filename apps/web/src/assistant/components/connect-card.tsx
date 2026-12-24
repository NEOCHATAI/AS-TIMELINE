"use client";

import { Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import { toast } from "sonner";
import type { AgentState } from "@/agent/host";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/ui";

/** The line that connects an agent, and the agents that are here. */
export function ConnectCard({ state }: { state: AgentState }) {
	return (
		<div className="flex flex-col gap-3">
			<ConnectLine text={state.prompt} />
			<SessionList state={state} />
			<p className="text-muted-foreground text-xs leading-relaxed">
				What the agent looks at goes to the company behind it, through your own account.
			</p>
		</div>
	);
}

function ConnectLine({ text }: { text: string }) {
	const [isCopied, setIsCopied] = useState(false);

	const copy = async () => {
		try {
			await navigator.clipboard.writeText(text);
			setIsCopied(true);
			setTimeout(() => setIsCopied(false), 1800);
		} catch {
			toast.error("Couldn't copy. Select the text and copy it yourself.");
		}
	};

	return (
		<div className="flex flex-col gap-2">
			<p className="text-xs font-medium">Copy this and send it to Claude Code, Codex or another agent on this computer</p>
			<p className="agent-command" data-testid="agent-prompt">{text}</p>
			<Button onClick={copy} className="w-full">
				<HugeiconsIcon icon={isCopied ? Tick02Icon : Copy01Icon} />
				{isCopied ? "Copied" : "Copy"}
			</Button>
		</div>
	);
}

function SessionList({ state }: { state: AgentState }) {
	const found = state.installed.filter(
		(agent) => agent.isInstalled && !state.sessions.some((session) => session.name === agent.name),
	);
	if (state.sessions.length === 0 && found.length === 0) return null;

	return (
		<ul className="group-card divide-border flex flex-col divide-y text-xs">
			{state.sessions.map((session) => (
				<li key={session.name} className="flex items-center gap-2.5 px-3 py-2.5">
					<span className={cn("agent-dot", !session.isLive && "is-idle")} />
					<span className="font-medium">{session.name}</span>
					<span className="text-muted-foreground ml-auto truncate">{describeSession({ session, state })}</span>
				</li>
			))}
			{found.map((agent) => (
				<li key={agent.id} className="flex items-center gap-2.5 px-3 py-2.5">
					<span className="agent-dot is-idle" />
					<span className="font-medium">{agent.name}</span>
					<span className="text-muted-foreground ml-auto">
						{agent.isRegistered ? "Set up, starts with its next chat" : "Found on this computer"}
					</span>
				</li>
			))}
		</ul>
	);
}

function describeSession({ session, state }: { session: AgentState["sessions"][number]; state: AgentState }) {
	if (state.chat.working === session.name) return "Working";
	if (state.chat.listening.includes(session.name)) return "Listening";
	if (!session.lastTool) return "Connected";
	const minutes = session.lastAt ? Math.floor((Date.now() - session.lastAt) / 60_000) : 0;
	return `${session.lastTool.replaceAll("_", " ")}, ${minutes < 1 ? "just now" : `${minutes} min ago`}`;
}
