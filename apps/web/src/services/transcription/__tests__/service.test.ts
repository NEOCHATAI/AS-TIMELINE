import { afterAll, beforeEach, expect, test } from "bun:test";
import { transcriptionService } from "../service";
import type { WorkerMessage, WorkerResponse } from "../worker";

/** Speaks the worker's language without a speech model: it "hears" the first sample. */
class QuickWorker extends EventTarget {
	static made: QuickWorker[] = [];
	static answers = true;
	static stops = true;
	readonly got: WorkerMessage[] = [];
	isTerminated = false;

	constructor() {
		super();
		QuickWorker.made.push(this);
	}

	postMessage(message: WorkerMessage) {
		this.got.push(message);
		if (message.type === "init") this.say({ type: "init-complete" });
		if (message.type === "cancel" && QuickWorker.stops) this.say({ type: "cancelled", id: message.id });
		if (message.type === "transcribe" && QuickWorker.answers) this.finish(message);
	}

	finish({ id, audio }: Extract<WorkerMessage, { type: "transcribe" }>) {
		this.say({ type: "transcribe-progress", id, progress: 50 });
		this.say({ type: "transcribe-complete", id, text: String(audio[0]), segments: [] });
	}

	terminate() {
		this.isTerminated = true;
	}

	private say(data: WorkerResponse) {
		setTimeout(() => this.dispatchEvent(new MessageEvent("message", { data })), 1);
	}
}

const real = globalThis.Worker;
beforeEach(() => {
	transcriptionService.terminate();
	Object.assign(QuickWorker, { made: [], answers: true, stops: true });
	globalThis.Worker = QuickWorker as unknown as typeof Worker;
});
afterAll(() => {
	transcriptionService.terminate();
	globalThis.Worker = real;
});

const hear = (value: number, more: { signal?: AbortSignal; onProgress?: (progress: { progress: number }) => void } = {}) =>
	transcriptionService.transcribe({ audioData: Float32Array.of(value), language: "en", ...more });
const until = async (check: () => boolean) => {
	while (!check()) await new Promise((resolve) => setTimeout(resolve, 1));
};

test("two at once each get their own words, one after the other", async () => {
	const results = await Promise.all([hear(1), hear(2), hear(3)]);
	expect(results.map(({ text }) => text)).toEqual(["1", "2", "3"]);
	expect(QuickWorker.made).toHaveLength(1);
});

test("tells how far it is", async () => {
	const seen: number[] = [];
	await hear(1, { onProgress: ({ progress }) => seen.push(progress) });
	expect(seen).toEqual([0, 50]);
});

test("stopping one lets the next go on", async () => {
	QuickWorker.answers = false;
	const stop = new AbortController();
	const first = hear(1, { signal: stop.signal });
	const second = hear(2);
	await until(() => QuickWorker.made[0]?.got.some(({ type }) => type === "transcribe") ?? false);
	QuickWorker.answers = true;
	stop.abort();
	await expect(first).rejects.toThrow("Transcription cancelled");
	expect((await second).text).toBe("2");
	expect(QuickWorker.made).toHaveLength(1);
});

test("one that was stopped while it waited never starts", async () => {
	const stop = new AbortController();
	const first = hear(1);
	const second = hear(2, { signal: stop.signal });
	stop.abort();
	await expect(second).rejects.toThrow("Transcription cancelled");
	expect((await first).text).toBe("1");
	expect(QuickWorker.made[0].got.filter(({ type }) => type === "transcribe")).toHaveLength(1);
});

test("a worker that won't stop is replaced", async () => {
	Object.assign(QuickWorker, { answers: false, stops: false });
	const first = hear(1);
	first.catch(() => {});
	await until(() => QuickWorker.made[0]?.got.some(({ type }) => type === "transcribe") ?? false);
	transcriptionService.cancel();
	await expect(first).rejects.toThrow("Transcription cancelled");
	expect(QuickWorker.made[0].isTerminated).toBe(true);
	QuickWorker.answers = true;
	expect((await hear(2)).text).toBe("2");
	expect(QuickWorker.made).toHaveLength(2);
}, 8000);
