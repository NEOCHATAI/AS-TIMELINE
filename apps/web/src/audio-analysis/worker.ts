import { analysisTasks, type AnalysisTask, type AnalysisTasks } from "./tasks";
import type { AudioSignal } from "./types";

export interface AnalysisRequest<TTask extends AnalysisTask = AnalysisTask> {
	id: number;
	task: TTask;
	signal: AudioSignal;
	options: AnalysisTasks[TTask]["options"];
}

export type AnalysisResponse =
	| { id: number; ok: true; result: unknown }
	| { id: number; ok: false; error: string };

self.onmessage = async ({ data }: MessageEvent<AnalysisRequest>) => {
	try {
		const run = analysisTasks[data.task] as (signal: AudioSignal, options: unknown) => unknown;
		const result = await run(data.signal, data.options);
		self.postMessage({ id: data.id, ok: true, result } satisfies AnalysisResponse);
	} catch (error) {
		self.postMessage({
			id: data.id,
			ok: false,
			error: error instanceof Error ? error.message : String(error),
		} satisfies AnalysisResponse);
	}
};
