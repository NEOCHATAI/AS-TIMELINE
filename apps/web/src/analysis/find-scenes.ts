import { ALL_FORMATS, BlobSource, CanvasSink, Input } from "mediabunny";
import { cutsFromDifferences, FRAME_HEIGHT, FRAME_WIDTH, frameDifference } from "./scene-cuts";

/** Reads a video file quickly at postage-stamp size and returns where its shots change (source seconds). */
export async function findScenes({
	file,
	start = 0,
	end = Number.POSITIVE_INFINITY,
	sensitivity,
	onProgress,
	signal,
}: {
	file: File;
	start?: number;
	end?: number;
	sensitivity?: number;
	onProgress?: (share: number) => void;
	signal?: AbortSignal;
}): Promise<number[]> {
	const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
	try {
		const track = await input.getPrimaryVideoTrack();
		if (!track || !(await track.canDecode())) throw new Error("This video can't be read.");
		const last = Math.min(end, await track.computeDuration());
		const sink = new CanvasSink(track, { width: FRAME_WIDTH, height: FRAME_HEIGHT, fit: "fill", poolSize: 1 });
		const scratch = new OffscreenCanvas(FRAME_WIDTH, FRAME_HEIGHT);
		const context = scratch.getContext("2d", { willReadFrequently: true });
		if (!context) throw new Error("No drawing surface.");

		const differences: number[] = [];
		const times: number[] = [];
		let previous: Uint8ClampedArray | null = null;
		let lastReport = 0;
		for await (const { canvas, timestamp } of sink.canvases(start, last)) {
			if (signal?.aborted) throw new DOMException("Stopped", "AbortError");
			context.drawImage(canvas, 0, 0);
			const { data } = context.getImageData(0, 0, FRAME_WIDTH, FRAME_HEIGHT);
			differences.push(previous ? frameDifference(previous, data) : 0);
			times.push(timestamp);
			previous = data;
			if (performance.now() - lastReport > 120) {
				lastReport = performance.now();
				onProgress?.((timestamp - start) / Math.max(0.001, last - start));
				// Let the interface breathe on long files.
				await new Promise((resolve) => setTimeout(resolve));
			}
		}
		return cutsFromDifferences({ differences, times, sensitivity });
	} finally {
		input.dispose();
	}
}
