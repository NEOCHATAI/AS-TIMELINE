"use client";

import { ArrowUp02Icon, StopIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type RefObject, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useEditor } from "@/editor/use-editor";
import { sendMessage, stopAgent } from "../session";
import { useChat } from "../store";

const MAX_LENGTH = 8000;

export function Composer({ isWorking, inputRef }: { isWorking: boolean; inputRef: RefObject<HTMLTextAreaElement | null> }) {
	const { draft, setDraft } = useChat();
	const [isSending, setIsSending] = useState(false);
	const selected = useEditor((e) => e.selection.getSelectedElements().length);
	const canSend = draft.trim().length > 0 && !isSending;

	const send = async () => {
		if (!canSend) return;
		setIsSending(true);
		try {
			await sendMessage(draft);
			setDraft("");
		} catch (error) {
			toast.error("The message wasn't sent", { description: error instanceof Error ? error.message : undefined });
		} finally {
			setIsSending(false);
		}
	};

	return (
		<div className="flex flex-col gap-1.5 px-3 pb-3">
			<div className="bg-accent focus-within:ring-ring flex items-end gap-1.5 rounded-[1.15rem] p-1.5 pl-3.5 focus-within:ring-2">
				<textarea
					ref={inputRef}
					value={draft}
					maxLength={MAX_LENGTH}
					rows={1}
					aria-label="Message to the agent"
					placeholder={isWorking ? "Add something…" : "Ask for an edit…"}
					style={{ fieldSizing: "content" }}
					className="placeholder:text-muted-foreground max-h-40 min-h-8 flex-1 resize-none bg-transparent py-1.5 text-[0.82rem] leading-relaxed outline-none"
					onChange={(event) => setDraft(event.target.value)}
					onKeyDown={(event) => {
						if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
						event.preventDefault();
						void send();
					}}
				/>
				{isWorking && !draft.trim() ? (
					<Button size="icon" variant="secondary" className="size-8 shrink-0 rounded-full" aria-label="Stop the agent" title="Stop" onClick={() => void stopAgent()}>
						<HugeiconsIcon icon={StopIcon} className="size-4" />
					</Button>
				) : (
					<Button size="icon" className="size-8 shrink-0 rounded-full" aria-label="Send" title="Send" disabled={!canSend} onClick={() => void send()}>
						<HugeiconsIcon icon={ArrowUp02Icon} className="size-4" />
					</Button>
				)}
			</div>
			<p className="text-muted-foreground px-2 text-[0.7rem]">
				{selected === 0 ? "The agent sees where the playhead is" : `The agent sees the ${selected === 1 ? "clip" : `${selected} clips`} you selected`}
			</p>
		</div>
	);
}
