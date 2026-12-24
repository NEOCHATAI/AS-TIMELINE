// Starts a reframe from a button or a shortcut: one at a time, and it can be stopped.

import { toast } from "sonner";
import type { EditorCore } from "@/core";
import { reframeTimeline, type ReframeResult } from "./actions";
import type { ReframeShape } from "./shapes";
import { useReframeWork } from "./work-store";

let running: AbortController | null = null;

export function stopReframe(): void {
	running?.abort();
}

export async function startReframe({ editor, shape }: { editor: EditorCore; shape: ReframeShape }): Promise<ReframeResult | null> {
	if (running) return null;
	const controller = new AbortController();
	running = controller;
	const { setShare } = useReframeWork.getState();
	setShare(0);
	try {
		const result = await reframeTimeline({ editor, shape, signal: controller.signal, onProgress: setShare });
		toast.success(`${result.name} is ready. Your original timeline is unchanged.`);
		if (result.unread.length > 0) toast.warning(`${result.unread.length === 1 ? `${result.unread[0]} couldn't be read, so it shows` : `${result.unread.length} clips couldn't be read, so they show`} the middle of the picture.`);
		return result;
	} catch (error) {
		if (!controller.signal.aborted) toast.error(error instanceof Error ? error.message : "That didn't work.");
		return null;
	} finally {
		running = null;
		setShare(null);
	}
}
