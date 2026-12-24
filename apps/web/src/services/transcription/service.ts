import type {
	TranscriptionLanguage,
	TranscriptionResult,
	TranscriptionProgress,
	TranscriptionModelId,
} from "@/transcription/types";
import {
	DEFAULT_TRANSCRIPTION_MODEL,
	TRANSCRIPTION_MODELS,
} from "@/transcription/models";
import type { WorkerMessage, WorkerResponse } from "./worker";

type ProgressCallback = (progress: TranscriptionProgress) => void;

/** A worker still busy with something cancelled is replaced after this long. */
const STOP_MS = 4000;

export class TranscriptionCancelledError extends Error {
	constructor() {
		super("Transcription cancelled");
		this.name = "TranscriptionCancelledError";
	}
}

class TranscriptionService {
	private worker: Worker | null = null;
	private currentModelId: TranscriptionModelId | null = null;
	/** Only one recording is heard at a time; the others wait here. */
	private queue: Promise<void> = Promise.resolve();
	private lastId = 0;
	private cancelCurrent: (() => void) | null = null;

	transcribe({
		audioData,
		language = "auto",
		modelId = DEFAULT_TRANSCRIPTION_MODEL,
		onProgress,
		signal,
	}: {
		audioData: Float32Array;
		language?: TranscriptionLanguage;
		modelId?: TranscriptionModelId;
		onProgress?: ProgressCallback;
		signal?: AbortSignal;
	}): Promise<TranscriptionResult> {
		const result = this.queue.then(async () => {
			const cancelled = new AbortController();
			const cancel = () => cancelled.abort();
			if (signal?.aborted) cancel();
			signal?.addEventListener("abort", cancel);
			this.cancelCurrent = cancel;
			try {
				if (cancelled.signal.aborted) throw new TranscriptionCancelledError();
				const worker = await this.loadModel({ modelId, onProgress, signal: cancelled.signal });
				return await this.listen({ worker, audioData, language, onProgress, signal: cancelled.signal });
			} finally {
				signal?.removeEventListener("abort", cancel);
				this.cancelCurrent = null;
			}
		});
		this.queue = result.then(
			() => {},
			() => {},
		);
		return result;
	}

	cancel() {
		this.cancelCurrent?.();
	}

	private listen({
		worker,
		audioData,
		language,
		onProgress,
		signal,
	}: {
		worker: Worker;
		audioData: Float32Array;
		language: TranscriptionLanguage;
		onProgress?: ProgressCallback;
		signal: AbortSignal;
	}): Promise<TranscriptionResult> {
		const id = ++this.lastId;
		return new Promise((resolve, reject) => {
			let stopTimer: ReturnType<typeof setTimeout> | undefined;
			const finish = () => {
				clearTimeout(stopTimer);
				worker.removeEventListener("message", handleMessage);
				worker.removeEventListener("error", handleError);
				signal.removeEventListener("abort", handleAbort);
			};
			const handleError = () => {
				finish();
				this.terminate();
				reject(new Error("The speech engine stopped. Try again, or pick a shorter part."));
			};
			const handleAbort = () => {
				worker.postMessage({ type: "cancel", id } satisfies WorkerMessage);
				stopTimer = setTimeout(() => {
					finish();
					this.terminate();
					reject(new TranscriptionCancelledError());
				}, STOP_MS);
			};
			const handleMessage = (event: MessageEvent<WorkerResponse>) => {
				const response = event.data;
				if (!("id" in response) || response.id !== id) return;

				switch (response.type) {
					case "transcribe-progress":
						onProgress?.({
							status: "transcribing",
							progress: response.progress,
							message: "Transcribing audio...",
						});
						break;

					case "transcribe-complete":
						finish();
						if (signal.aborted) reject(new TranscriptionCancelledError());
						else resolve({ text: response.text, segments: response.segments, language });
						break;

					case "transcribe-error":
						finish();
						reject(new Error(response.error));
						break;

					case "cancelled":
						finish();
						reject(new TranscriptionCancelledError());
						break;
				}
			};

			worker.addEventListener("message", handleMessage);
			worker.addEventListener("error", handleError);
			signal.addEventListener("abort", handleAbort);
			onProgress?.({ status: "transcribing", progress: 0, message: "Transcribing audio..." });
			worker.postMessage({
				type: "transcribe",
				id,
				audio: audioData,
				language,
			} satisfies WorkerMessage);
		});
	}

	private async loadModel({
		modelId,
		onProgress,
		signal,
	}: {
		modelId: TranscriptionModelId;
		onProgress?: ProgressCallback;
		signal: AbortSignal;
	}): Promise<Worker> {
		if (this.worker && this.currentModelId === modelId) return this.worker;
		this.terminate();

		const model = TRANSCRIPTION_MODELS.find((m) => m.id === modelId);
		if (!model) {
			throw new Error(`Unknown model: ${modelId}`);
		}

		const worker = new Worker(new URL("./worker.ts", import.meta.url), {
			type: "module",
		});
		this.worker = worker;

		return new Promise((resolve, reject) => {
			const finish = () => {
				worker.removeEventListener("message", handleMessage);
				worker.removeEventListener("error", handleError);
				signal.removeEventListener("abort", handleAbort);
			};
			const fail = (error: Error) => {
				finish();
				this.terminate();
				reject(error);
			};
			const handleAbort = () => fail(new TranscriptionCancelledError());
			const handleError = () => fail(new Error("The speech engine could not start."));
			const handleMessage = (event: MessageEvent<WorkerResponse>) => {
				const response = event.data;

				switch (response.type) {
					case "init-progress":
						onProgress?.({
							status: "loading-model",
							progress: response.progress,
							message: `Loading ${model.name} model...`,
						});
						break;

					case "init-complete":
						finish();
						this.currentModelId = modelId;
						resolve(worker);
						break;

					case "init-error":
						fail(new Error(response.error));
						break;
				}
			};

			worker.addEventListener("message", handleMessage);
			worker.addEventListener("error", handleError);
			signal.addEventListener("abort", handleAbort);

			worker.postMessage({
				type: "init",
				modelId: model.huggingFaceId,
			} satisfies WorkerMessage);
		});
	}

	terminate() {
		this.worker?.terminate();
		this.worker = null;
		this.currentModelId = null;
	}
}

export const transcriptionService = new TranscriptionService();
