"use client";

import { Alert02Icon, ArrowTurnBackwardIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useLayoutEffect, useRef } from "react";
import ReactMarkdown from "react-markdown";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useEditor } from "@/editor/use-editor";
import { cn } from "@/utils/ui";
import { groupSteps } from "../log";
import { canUndoAnswer, takeBackMessage, undoAnswer } from "../session";
import type { AgentMessage, ChatEntry, PersonMessage, TurnResult, Work } from "../types";

/** Close enough to the end to keep following it. */
const FOLLOW_PX = 80;

export function ChatLog({ entries, working }: { entries: ChatEntry[]; working: string | null }) {
	const ref = useRef<HTMLDivElement>(null);
	const isFollowing = useRef(true);
	const isQuiet = working !== null && !entries.some((entry) => entry.kind === "work" && entry.steps.some(({ state }) => state === "running"));

	// biome-ignore lint/correctness/useExhaustiveDependencies: new entries are what moves the end.
	useLayoutEffect(() => {
		const log = ref.current;
		if (log && isFollowing.current) log.scrollTop = log.scrollHeight;
	}, [entries, isQuiet]);

	return (
		<div
			ref={ref}
			role="log"
			aria-label="Conversation"
			className="scrollbar-hidden flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3"
			onScroll={({ currentTarget: log }) => {
				isFollowing.current = log.scrollHeight - log.scrollTop - log.clientHeight < FOLLOW_PX;
			}}
		>
			{entries.map((entry) => (
				<Entry key={entry.id} entry={entry} />
			))}
			{isQuiet && (
				<p className="text-muted-foreground flex items-center gap-2 text-xs">
					<Spinner className="size-3.5" />
					{working} is working
				</p>
			)}
		</div>
	);
}

function Entry({ entry }: { entry: ChatEntry }) {
	switch (entry.kind) {
		case "person":
			return <PersonBubble message={entry} />;
		case "agent":
			return <AgentText message={entry} />;
		case "work":
			return <WorkList work={entry} />;
		case "result":
			return <ResultLine result={entry} />;
	}
}

function PersonBubble({ message }: { message: PersonMessage }) {
	return (
		<div className="flex max-w-[88%] flex-col items-end gap-1 self-end">
			<p className={cn("bg-primary rounded-2xl rounded-br-md px-3 py-2 text-[0.82rem] text-primary-foreground leading-relaxed break-words whitespace-pre-wrap select-text", message.isWaiting && "opacity-60")}>
				{message.text}
			</p>
			{message.isWaiting && (
				<p className="text-muted-foreground flex items-center gap-1.5 text-[0.7rem]">
					Waiting for the agent
					<button type="button" className="text-foreground cursor-pointer font-medium hover:underline" onClick={() => void takeBackMessage(message.id)}>
						Take back
					</button>
				</p>
			)}
		</div>
	);
}

function AgentText({ message }: { message: AgentMessage }) {
	return (
		<div className="agent-text text-[0.82rem] leading-relaxed break-words select-text">
			{/* Pictures would be fetched from the web, so they are left out. */}
			<ReactMarkdown disallowedElements={["img"]} components={{ a: ({ children, href }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> }}>
				{message.text}
			</ReactMarkdown>
		</div>
	);
}

function WorkList({ work }: { work: Work }) {
	return (
		<ul className="text-muted-foreground flex flex-col gap-1 text-xs">
			{groupSteps(work.steps).map(({ id, label, count, state, error }) => (
				<li key={id} className="flex min-w-0 items-center gap-2" title={error}>
					{state === "running" ? (
						<Spinner className="size-3.5 shrink-0" />
					) : (
						<HugeiconsIcon icon={state === "ok" ? Tick02Icon : Alert02Icon} className={cn("size-3.5 shrink-0", state === "failed" && "text-destructive")} />
					)}
					<span className="truncate">
						{label}
						{count > 1 && `, ${count} times`}
						{state === "failed" && `: ${error ?? "didn't work"}`}
					</span>
				</li>
			))}
		</ul>
	);
}

const ENDS = { finished: null, stopped: "Stopped", left: "The agent disconnected" };

function ResultLine({ result }: { result: TurnResult }) {
	const canUndo = useEditor(() => canUndoAnswer(result.id));
	const words = [ENDS[result.reason], result.changes > 0 && (result.isUndone ? "Changes undone" : `${result.changes} ${result.changes === 1 ? "change" : "changes"}`)].filter(Boolean);

	return (
		<div className="text-muted-foreground flex min-h-7 items-center gap-2 text-xs">
			<span>{words.join(". ")}</span>
			{canUndo && !result.isUndone && (
				<Button
					variant="secondary"
					size="sm"
					className="ml-auto h-7 rounded-full px-2.5 text-xs"
					onClick={() => {
						if (!undoAnswer(result.id)) toast.error("Something was changed since. Use Undo instead.");
					}}
				>
					<HugeiconsIcon icon={ArrowTurnBackwardIcon} className="size-3.5" />
					Undo all of it
				</Button>
			)}
		</div>
	);
}
