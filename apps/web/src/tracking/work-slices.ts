// Keeps long analysis jobs from freezing the interface, and lets them be stopped.

const SLICE_MS = 10;

/** A message instead of a timer: timers are slowed to one a second while the window is hidden. */
function nextTask(): Promise<void> {
	return new Promise((resolve) => {
		const { port1, port2 } = new MessageChannel();
		port1.onmessage = () => {
			port1.close();
			resolve();
		};
		port2.postMessage(null);
	});
}

export function throwIfStopped(signal: AbortSignal | undefined): void {
	if (signal?.aborted) throw new DOMException("Stopped", "AbortError");
}

/** Call the returned function between pieces of work: it hands control back once a slice is used up. */
export function createWorkSlices({ signal }: { signal?: AbortSignal } = {}): () => Promise<void> {
	let sliceStart = performance.now();
	return async () => {
		throwIfStopped(signal);
		if (performance.now() - sliceStart < SLICE_MS) return;
		await nextTask();
		sliceStart = performance.now();
		throwIfStopped(signal);
	};
}
