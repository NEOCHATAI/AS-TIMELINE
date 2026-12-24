import { analysisTasks, type AnalysisTask, type AnalysisTasks } from "./tasks";
import type { AudioSignal } from "./types";
import type { AnalysisRequest, AnalysisResponse } from "./worker";

let worker: Worker | null = null;
let nextId = 0;
const pending = new Map<number, (response: AnalysisResponse) => void>();

function getWorker(): Worker {
	if (worker) return worker;
	worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
	worker.onmessage = ({ data }: MessageEvent<AnalysisResponse>) => {
		pending.get(data.id)?.(data);
		pending.delete(data.id);
	};
	worker.onerror = (event) => {
		for (const [id, settle] of pending) {
			settle({ id, ok: false, error: event.message || "Audio analysis stopped" });
		}
		pending.clear();
		worker?.terminate();
		worker = null;
	};
	return worker;
}

/**
 * Runs one analysis off the main thread. The samples are copied, unless
 * `giveAway` says the caller is done with them.
 */
export async function analyze<TTask extends AnalysisTask>(
	task: TTask,
	signal: AudioSignal,
	options: AnalysisTasks[TTask]["options"],
	{ giveAway = false }: { giveAway?: boolean } = {},
): Promise<AnalysisTasks[TTask]["result"]> {
	if (typeof Worker === "undefined") return analysisTasks[task](signal, options);
	const id = nextId++;
	const response = await new Promise<AnalysisResponse>((resolve) => {
		pending.set(id, resolve);
		getWorker().postMessage(
			{ id, task, signal, options } satisfies AnalysisRequest<TTask>,
			giveAway ? [...new Set(signal.channels.map((samples) => samples.buffer as ArrayBuffer))] : [],
		);
	});
	if (!response.ok) throw new Error(response.error);
	return response.result as AnalysisTasks[TTask]["result"];
}
