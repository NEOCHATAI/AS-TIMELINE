"use client";

import { Cancel01Icon, Delete02Icon, Settings01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useEffect, useRef } from "react";
import { getHost, type AgentState } from "@/agent/host";
import { useActionHandler } from "@/actions/use-action-handler";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/utils/ui";
import { useAssistantPanel, useChat } from "../store";
import { ChatLog } from "./chat-log";
import { Composer } from "./composer";
import { ConnectCard } from "./connect-card";

const IDEAS = [
	"Make a first cut from the files I imported",
	"Clean up the speech: filler words, pauses, repeats",
	"Make short clips of the best moments",
	"Cut this to the beat of the music",
	"Make the colours of all clips match",
	"Watch it and tell me what drags",
];

const refresh = () => getHost()?.agent.getState().then((agents) => useChat.setState({ agents }));

/** The chat at the side of the editor. */
export function AssistantPanel() {
	const { isOpen, toggle } = useAssistantPanel();
	const agents = useChat((state) => state.agents);
	useActionHandler("toggle-assistant", toggle, undefined);

	if (!isOpen || !agents) return null;
	return <Panel agents={agents} />;
}

function Panel({ agents }: { agents: AgentState }) {
	const { setIsOpen } = useAssistantPanel();
	const { entries, setDraft } = useChat();
	const inputRef = useRef<HTMLTextAreaElement>(null);
	const { listening, working } = agents.chat;
	const isReady = agents.enabled && (listening.length > 0 || working !== null);
	const isWaiting = entries.some((entry) => entry.kind === "person" && entry.isWaiting);

	// Which agents are installed is only looked up when asked for.
	useEffect(() => {
		void refresh();
	}, []);

	const status = !agents.enabled ? "Agents are switched off" : working ? `${working} is working` : listening.length > 0 ? `${listening[0]} is listening` : "No agent is listening";

	return (
		<aside aria-label="Edit by asking" data-testid="assistant" className="flex w-[22rem] shrink-0 flex-col pr-2.5 pb-2.5">
			<div className="panel flex min-h-0 flex-1 flex-col overflow-hidden">
				<header className="flex items-center gap-2 py-2 pr-2 pl-4">
					<span className={cn("agent-dot", !agents.enabled && "is-off", agents.enabled && !isReady && "is-idle", working && "is-busy")} />
					<h2 className="min-w-0 flex-1 truncate text-[0.82rem] font-semibold" aria-live="polite">{status}</h2>
					{entries.length > 0 && !working && (
						<Button variant="ghost" size="icon" className="size-8" aria-label="Clear the conversation" title="Clear the conversation" onClick={() => useChat.setState({ entries: entries.filter((entry) => entry.kind === "person" && entry.isWaiting) })}>
							<HugeiconsIcon icon={Delete02Icon} className="size-4" />
						</Button>
					)}
					<Settings agents={agents} />
					<Button variant="ghost" size="icon" className="size-8" aria-label="Close the chat" title="Close" onClick={() => setIsOpen(false)}>
						<HugeiconsIcon icon={Cancel01Icon} className="size-4" />
					</Button>
				</header>

				{!agents.enabled ? (
					<Off />
				) : (
					<>
						{entries.length > 0 ? <ChatLog entries={entries} working={working} /> : <Welcome agents={agents} isReady={isReady} onPick={(idea) => {
							setDraft(idea);
							inputRef.current?.focus();
						}} />}
						{entries.length > 0 && !isReady && isWaiting && <NobodyListens agents={agents} />}
						<Composer isWorking={working !== null} inputRef={inputRef} />
					</>
				)}
			</div>
		</aside>
	);
}

function Welcome({ agents, isReady, onPick }: { agents: AgentState; isReady: boolean; onPick: (idea: string) => void }) {
	return (
		<div className="scrollbar-hidden flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-3">
			<div className="flex flex-col gap-1">
				<h3 className="text-sm font-semibold">Edit by asking</h3>
				<p className="text-muted-foreground text-xs leading-relaxed">
					Say what you want, and your own Claude Code or Codex does it on your timeline. It can watch and listen to the video, and you can undo all of it.
				</p>
			</div>
			{isReady ? (
				<ul className="flex flex-col items-start gap-1.5">
					{IDEAS.map((idea) => (
						<li key={idea}>
							<button type="button" className="press bg-accent hover:bg-muted cursor-pointer rounded-full px-3 py-1.5 text-left text-xs font-medium" onClick={() => onPick(idea)}>
								{idea}
							</button>
						</li>
					))}
				</ul>
			) : (
				<ConnectCard state={agents} />
			)}
		</div>
	);
}

/** An agent may be connected and busy elsewhere: it has to be asked to listen. */
function NobodyListens({ agents }: { agents: AgentState }) {
	return (
		<div className="border-border mx-3 mb-2 flex max-h-[45%] flex-col gap-2 overflow-y-auto rounded-2xl border p-3">
			<p className="text-xs leading-relaxed">No agent is listening yet. Your message goes out as soon as one is.</p>
			<ConnectCard state={agents} />
		</div>
	);
}

function Off() {
	return (
		<div className="flex flex-1 flex-col items-start gap-3 px-4 py-3">
			<p className="text-muted-foreground text-xs leading-relaxed">Agents on this computer can't see or change your projects.</p>
			<Button onClick={() => getHost()?.agent.setEnabled(true).then((agents) => useChat.setState({ agents }))}>Allow agents</Button>
		</div>
	);
}

function Settings({ agents }: { agents: AgentState }) {
	return (
		<Popover onOpenChange={(isOpen) => isOpen && void refresh()}>
			<PopoverTrigger asChild>
				<Button variant="ghost" size="icon" className="size-8" aria-label="Agents" title="Agents">
					<HugeiconsIcon icon={Settings01Icon} className="size-4" />
				</Button>
			</PopoverTrigger>
			<PopoverContent align="end" className="flex w-[25rem] flex-col gap-4">
				<div className="flex items-center justify-between gap-4">
					<h2 className="text-sm font-semibold">Let agents on this computer edit</h2>
					<Switch
						aria-label="Allow AI agents"
						checked={agents.enabled}
						onCheckedChange={(enabled) => getHost()?.agent.setEnabled(enabled).then((next) => useChat.setState({ agents: next }))}
					/>
				</div>
				{agents.enabled && <ConnectCard state={agents} />}
			</PopoverContent>
		</Popover>
	);
}
