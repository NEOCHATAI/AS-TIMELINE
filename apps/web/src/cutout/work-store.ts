// The cut-out being made from the panel: one at a time, with progress.

import { toast } from "sonner";
import { create } from "zustand";
import type { CutoutProgress } from "./run";

interface CutoutWork extends CutoutProgress {
	clipId: string;
}

export const useCutoutWork = create<{ work: CutoutWork | null }>()(() => ({ work: null }));

let running: AbortController | null = null;

export const stopCutout = () => running?.abort();

export async function startCutout({
	clipId,
	job,
}: {
	clipId: string;
	job: (options: { signal: AbortSignal; onProgress: (progress: CutoutProgress) => void }) => Promise<unknown>;
}): Promise<void> {
	stopCutout();
	const controller = new AbortController();
	running = controller;
	useCutoutWork.setState({ work: { clipId, stage: "work", share: 0 } });
	try {
		await job({
			signal: controller.signal,
			onProgress: (progress) => running === controller && useCutoutWork.setState({ work: { clipId, ...progress } }),
		});
	} catch (error) {
		if (!controller.signal.aborted) toast.error(error instanceof Error ? error.message : "That didn't work.");
	} finally {
		if (running === controller) {
			running = null;
			useCutoutWork.setState({ work: null });
		}
	}
}
