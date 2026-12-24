import type { GifSize } from "./gif-writer";
import type { GifRequest, GifResponse } from "./worker";

type Bytes = Uint8Array<ArrayBuffer>;

/** A GIF being made in a worker, so the page stays usable. Answers come back in the order of the calls. */
export interface GifEncoder {
	/** Takes the pixels away from the caller. Resolves to the bytes that are ready. */
	add: (args: { pixels: Uint8ClampedArray<ArrayBuffer>; at: number }) => Promise<Bytes>;
	finish: (args: { until: number }) => Promise<Bytes>;
	close: () => void;
}

export function openGifEncoder(size: GifSize): GifEncoder {
	const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
	const waiting: Array<{ resolve: (bytes: Bytes) => void; reject: (error: Error) => void }> = [];
	let failure: Error | null = null;

	worker.onmessage = ({ data }: MessageEvent<GifResponse>) => {
		const next = waiting.shift();
		if (data.ok) next?.resolve(data.bytes);
		else next?.reject(new Error(data.error));
	};
	const stop = (error: Error) => {
		failure ??= error;
		worker.terminate();
		for (const { reject } of waiting.splice(0)) reject(failure);
	};
	worker.onerror = (event) => stop(new Error(event.message || "Making the GIF stopped."));

	const ask = (request: GifRequest, transfer: ArrayBuffer[] = []): Promise<Bytes> =>
		new Promise((resolve, reject) => {
			if (failure) return reject(failure);
			waiting.push({ resolve, reject });
			worker.postMessage(request, transfer);
		});

	// If this goes wrong, so does the first picture, and that one is waited for.
	ask({ kind: "open", size }).catch(() => {});
	return {
		add: ({ pixels, at }) => ask({ kind: "add", pixels, at }, [pixels.buffer]),
		finish: ({ until }) => ask({ kind: "finish", until }),
		close: () => stop(new Error("Making the GIF was stopped.")),
	};
}
