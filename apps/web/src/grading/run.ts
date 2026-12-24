// Starts automatic grading from a button: one job at a time, with progress,
// and stopped by the same button.

import { toast } from "sonner";
import type { EditorCore } from "@/core";
import type { Point } from "@/follow/place";
import { autoColor, type FilmedClip, pickWhiteBalance } from "./actions";
import type { Running } from "./read-frames";
import { useGradingWork } from "./work-store";

let running: AbortController | null = null;

export function stopGradingJob(): void {
	running?.abort();
}

export async function runGradingJob<T>({ kind, job }: { kind: "auto" | "match"; job: (options: Required<Running>) => Promise<T> }): Promise<T | null> {
	stopGradingJob();
	const controller = new AbortController();
	running = controller;
	const { setJob } = useGradingWork.getState();
	setJob({ kind, share: 0 });
	try {
		return await job({
			signal: controller.signal,
			onProgress: (share) => {
				if (running === controller) setJob({ kind, share });
			},
		});
	} catch (error) {
		if (!controller.signal.aborted) toast.error(messageOf(error));
		return null;
	} finally {
		if (running === controller) {
			running = null;
			setJob(null);
		}
	}
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "That didn't work.");

export async function startAutoColor(editor: EditorCore): Promise<void> {
	const results = await runGradingJob({ kind: "auto", job: (options) => autoColor({ editor, ...options }) });
	if (!results) return;
	const changed = results.filter(({ isChanged }) => isChanged).length;
	if (changed === 0) toast.info("The color looks right already, so nothing was changed.");
	else toast.success(changed === 1 ? "Color set. Fine-tune it with the sliders." : `Color set on ${changed} clips.`);
}

export async function startPick(options: { editor: EditorCore; clip: FilmedClip; at: Point }): Promise<void> {
	try {
		await pickWhiteBalance(options);
		useGradingWork.getState().setPickingOn(null);
	} catch (error) {
		// Still picking, so another spot can be tried.
		toast.error(messageOf(error));
	}
}
