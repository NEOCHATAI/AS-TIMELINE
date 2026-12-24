import {
	env,
	pipeline,
	type AutomaticSpeechRecognitionPipeline,
	type AutomaticSpeechRecognitionOutput,
	type TextStreamer,
} from "@huggingface/transformers";
import { groupWords } from "@/transcription/words";
import type { TranscriptionSegment } from "@/transcription/types";
import {
	DEFAULT_CHUNK_LENGTH_SECONDS,
	DEFAULT_STRIDE_SECONDS,
	DEFAULT_TRANSCRIPTION_SAMPLE_RATE,
} from "@/transcription/audio";

export type WorkerMessage =
	| { type: "init"; modelId: string }
	| { type: "transcribe"; id: number; audio: Float32Array; language: string }
	| { type: "cancel"; id: number };

export type WorkerResponse =
	| { type: "init-progress"; progress: number }
	| { type: "init-complete" }
	| { type: "init-error"; error: string }
	| { type: "transcribe-progress"; id: number; progress: number }
	| {
			type: "transcribe-complete";
			id: number;
			text: string;
			segments: TranscriptionSegment[];
	  }
	| { type: "transcribe-error"; id: number; error: string }
	/** The work has really stopped, so the next one can start. */
	| { type: "cancelled"; id: number };

// Use the runtime bundled with the app (see scripts/copy-speech-runtime.mjs).
if (env.backends.onnx.wasm) {
	env.backends.onnx.wasm.wasmPaths = `${self.location.origin}/ort/`;
}

let transcriber: AutomaticSpeechRecognitionPipeline | null = null;
const cancelled = new Set<number>();
let lastReportedProgress = -1;
const fileBytes = new Map<string, { loaded: number; total: number }>();

self.onmessage = async (event: MessageEvent<WorkerMessage>) => {
	const message = event.data;

	switch (message.type) {
		case "init":
			await handleInit({ modelId: message.modelId });
			break;
		case "transcribe":
			await handleTranscribe(message);
			break;
		case "cancel":
			cancelled.add(message.id);
			break;
	}
};

async function handleInit({ modelId }: { modelId: string }) {
	lastReportedProgress = -1;
	fileBytes.clear();

	try {
		transcriber = (await pipeline("automatic-speech-recognition", modelId, {
			dtype: "q4",
			device: "auto",
			progress_callback: (progressInfo: {
				status?: string;
				file?: string;
				loaded?: number;
				total?: number;
			}) => {
				const file = progressInfo.file;
				if (!file) return;

				const loaded = progressInfo.loaded ?? 0;
				const total = progressInfo.total ?? 0;

				if (progressInfo.status === "progress" && total > 0) {
					fileBytes.set(file, { loaded, total });
				} else if (progressInfo.status === "done") {
					const existing = fileBytes.get(file);
					if (existing) {
						fileBytes.set(file, {
							loaded: existing.total,
							total: existing.total,
						});
					}
				}

				// sum all bytes
				let totalLoaded = 0;
				let totalSize = 0;
				for (const { loaded, total } of fileBytes.values()) {
					totalLoaded += loaded;
					totalSize += total;
				}

				if (totalSize === 0) return;

				const overallProgress = (totalLoaded / totalSize) * 100;
				const roundedProgress = Math.floor(overallProgress);

				if (roundedProgress !== lastReportedProgress) {
					lastReportedProgress = roundedProgress;
					self.postMessage({
						type: "init-progress",
						progress: roundedProgress,
					} satisfies WorkerResponse);
				}
			},
		})) as unknown as AutomaticSpeechRecognitionPipeline;

		self.postMessage({ type: "init-complete" } satisfies WorkerResponse);
	} catch (error) {
		self.postMessage({
			type: "init-error",
			error: error instanceof Error ? error.message : "Failed to load model",
		} satisfies WorkerResponse);
	}
}

/** How many pieces the audio is heard in. Each one overlaps its neighbours. */
function countChunks({ seconds }: { seconds: number }): number {
	const step = DEFAULT_CHUNK_LENGTH_SECONDS - 2 * DEFAULT_STRIDE_SECONDS;
	return 1 + Math.max(0, Math.ceil((seconds - DEFAULT_CHUNK_LENGTH_SECONDS) / step));
}

async function handleTranscribe({
	id,
	audio,
	language,
}: {
	id: number;
	audio: Float32Array;
	language: string;
}) {
	if (!transcriber) {
		self.postMessage({
			type: "transcribe-error",
			id,
			error: "Model not initialized",
		} satisfies WorkerResponse);
		return;
	}

	const chunks = countChunks({ seconds: audio.length / DEFAULT_TRANSCRIPTION_SAMPLE_RATE });
	let heard = 0;
	// Called for every piece of a word and at the end of every chunk, which makes it the place to stop and to count.
	const streamer = {
		put: () => {
			if (cancelled.has(id)) throw new Error("Cancelled");
		},
		end: () => {
			heard++;
			self.postMessage({
				type: "transcribe-progress",
				id,
				progress: Math.min(100, Math.round((heard / chunks) * 100)),
			} satisfies WorkerResponse);
		},
	};

	try {
		const options = {
			chunk_length_s: DEFAULT_CHUNK_LENGTH_SECONDS,
			stride_length_s: DEFAULT_STRIDE_SECONDS,
			language: language === "auto" ? undefined : language,
			return_timestamps: "word" as const,
			// The library only calls these two, as with its own BaseStreamer, but its types ask for the bigger one.
			streamer: streamer as unknown as TextStreamer,
		};
		const rawResult = await transcriber(audio, options);

		if (cancelled.has(id)) throw new Error("Cancelled");

		const result: AutomaticSpeechRecognitionOutput = Array.isArray(rawResult)
			? rawResult[0]
			: rawResult;

		const words = (result.chunks ?? []).flatMap(({ text, timestamp }) => {
			const clean = text.trim();
			if (!clean || !timestamp) return [];
			const start = timestamp[0] ?? 0;
			return [{ text: clean, start, end: Math.max(start + 0.02, timestamp[1] ?? start + 0.3) }];
		});
		const segments: TranscriptionSegment[] = groupWords({ words });

		self.postMessage({
			type: "transcribe-complete",
			id,
			text: result.text,
			segments,
		} satisfies WorkerResponse);
	} catch (error) {
		if (cancelled.delete(id)) {
			self.postMessage({ type: "cancelled", id } satisfies WorkerResponse);
			return;
		}
		self.postMessage({
			type: "transcribe-error",
			id,
			error: error instanceof Error ? error.message : "Transcription failed",
		} satisfies WorkerResponse);
	}
}
