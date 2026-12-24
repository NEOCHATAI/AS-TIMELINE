// Starts the long jobs from the panel: one at a time, with progress, and
// stopped by the same button.

import { toast } from "sonner";
import type { EditorCore } from "@/core";
import type { ClipStabilizer, VideoElement } from "@/timeline";
import type { FractionBox } from "@/tracking/types";
import { type ClipRef, followTarget, steadyClip } from "./actions";
import { useFollowStore } from "./follow-store";

let running: AbortController | null = null;

export function stopWork(): void {
	running?.abort();
}

async function run({
	clipId,
	kind,
	job,
}: {
	clipId: string;
	kind: "steady" | "follow";
	job: (options: { signal: AbortSignal; onProgress: (share: number) => void }) => Promise<void>;
}): Promise<void> {
	stopWork();
	const controller = new AbortController();
	running = controller;
	const { setWork } = useFollowStore.getState();
	setWork({ clipId, kind, share: 0 });
	try {
		await job({
			signal: controller.signal,
			onProgress: (share) => running === controller && setWork({ clipId, kind, share }),
		});
	} catch (error) {
		if (!controller.signal.aborted) toast.error(error instanceof Error ? error.message : "That didn't work.");
	} finally {
		if (running === controller) {
			running = null;
			setWork(null);
		}
	}
}

export function startSteadying(options: ClipRef & Pick<ClipStabilizer, "mode" | "smoothness" | "maxZoom">): Promise<void> {
	return run({
		clipId: options.clip.id,
		kind: "steady",
		job: async (running) => {
			await steadyClip({ ...options, ...running });
		},
	});
}

export function startFollowing({
	editor,
	clip,
	box,
	localTime,
}: {
	editor: EditorCore;
	trackId: string;
	clip: VideoElement;
	box: FractionBox;
	localTime: number;
}): Promise<void> {
	const { setDrawingOn, setTarget } = useFollowStore.getState();
	setDrawingOn(null);
	setTarget({ clipId: clip.id, target: null });
	return run({
		clipId: clip.id,
		kind: "follow",
		job: async (running) => setTarget({ clipId: clip.id, target: await followTarget({ editor, clip, box, localTime, ...running }) }),
	});
}
