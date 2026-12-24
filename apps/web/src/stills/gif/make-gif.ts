import type { TimeRange } from "@/range/marks";
import { type MediaTime, roundMediaTime, TICKS_PER_SECOND } from "@/wasm";
import { openGifEncoder } from "./encoder";
import type { GifSize } from "./gif-writer";

/** GIFs count time in hundredths of a second. */
const TICKS_PER_CENTISECOND = TICKS_PER_SECOND / 100;

export class CancelledError extends Error {}

/**
 * Turns part of a timeline into a GIF. The next picture is drawn while the
 * worker is busy with the last one, and never more than one waits.
 */
export async function makeGif({
	size,
	range,
	fps,
	draw,
	write,
	onProgress,
	signal,
}: {
	size: GifSize;
	range: TimeRange;
	/** Pictures per second. */
	fps: number;
	draw: (time: MediaTime) => Promise<Uint8ClampedArray<ArrayBuffer>>;
	write: (bytes: Uint8Array<ArrayBuffer>) => Promise<void> | void;
	onProgress?: (progress: number) => void;
	signal?: AbortSignal;
}): Promise<void> {
	const length = range.end - range.start;
	const step = TICKS_PER_SECOND / fps;
	const count = Math.max(1, Math.round(length / step));
	const encoder = openGifEncoder(size);
	try {
		let busy: Promise<void> = Promise.resolve();
		for (let index = 0; index < count; index++) {
			const pixels = await draw(roundMediaTime({ time: range.start + index * step }));
			await busy;
			if (signal?.aborted) throw new CancelledError();
			busy = encoder.add({ pixels, at: Math.round((index * step) / TICKS_PER_CENTISECOND) }).then(write);
			// Waited for in the next round. Until then a problem must not count as unhandled.
			busy.catch(() => {});
			onProgress?.((index + 1) / (count + 1));
		}
		await busy;
		if (signal?.aborted) throw new CancelledError();
		await write(await encoder.finish({ until: Math.round((count * step) / TICKS_PER_CENTISECOND) }));
		onProgress?.(1);
	} finally {
		encoder.close();
	}
}
