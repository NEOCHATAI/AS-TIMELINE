// Talks to the worker: one job at a time, stopped by ending the worker.

import type { CutoutAnswer, CutoutRequest } from "./worker";

export interface CutoutProgress {
	stage: "download" | "work";
	share: number;
}

type Result<T extends CutoutRequest["type"]> = Extract<CutoutAnswer, { type: T }>;

/** The network stays in memory this long, in case another clip follows. */
const IDLE_MS = 60_000;

let worker: Worker | null = null;
let isBusy = false;
let idle: ReturnType<typeof setTimeout> | undefined;

function endWorker(): void {
	clearTimeout(idle);
	worker?.terminate();
	worker = null;
}

export async function runCutout<T extends CutoutRequest["type"]>({
	request,
	transfer = [],
	signal,
	onProgress,
}: {
	request: Extract<CutoutRequest, { type: T }>;
	transfer?: Transferable[];
	signal?: AbortSignal;
	onProgress?: (progress: CutoutProgress) => void;
}): Promise<Result<T>> {
	signal?.throwIfAborted();
	if (isBusy) throw new Error("Another cut-out is still being made.");
	isBusy = true;
	clearTimeout(idle);
	worker ??= new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
	const current = worker;
	let isDone = false;
	try {
		const result = await new Promise<Result<T>>((resolve, reject) => {
			signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
			current.onerror = (event) => reject(new Error(event.message || "The cut-out stopped working."));
			current.onmessage = ({ data }: MessageEvent<CutoutAnswer>) => {
				if (data.type === "progress") onProgress?.(data);
				else if (data.type === "error") reject(new Error(data.message));
				else resolve(data as Result<T>);
			};
			current.postMessage(request, transfer);
		});
		isDone = true;
		return result;
	} finally {
		isBusy = false;
		// Stopped or failed: whatever it was doing ends with it.
		if (isDone) idle = setTimeout(endWorker, IDLE_MS);
		else endWorker();
	}
}
