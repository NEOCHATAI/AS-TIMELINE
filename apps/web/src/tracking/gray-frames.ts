// Decodes a stretch of a video file into small grey frames for motion analysis.

import { ALL_FORMATS, BlobSource, CanvasSink, Input } from "mediabunny";
import type { GrayFrame } from "./types";
import { createWorkSlices, throwIfStopped } from "./work-slices";

/** The size a picture gets when its longer side may be at most `maxSide`. Never larger than it is. */
export function analysisSize({
	width,
	height,
	maxSide,
}: {
	width: number;
	height: number;
	maxSide: number;
}): { width: number; height: number } {
	const scale = Math.min(1, maxSide / Math.max(width, height));
	return {
		width: Math.max(1, Math.round(width * scale)),
		height: Math.max(1, Math.round(height * scale)),
	};
}

/** Brightness (Rec. 601) of RGBA pixels. */
export function grayFromRgba({ rgba }: { rgba: Uint8ClampedArray }): Float32Array {
	const gray = new Float32Array(rgba.length >> 2);
	for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
		gray[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
	}
	return gray;
}

/**
 * Calls `onFrame` for every frame shown from `start` up to (not including) `end`, in order. The first one
 * may begin a little before `start`: it is the frame that is on screen at that moment. Each frame's `gray`
 * is a new array, so it may be kept. Return false from `onFrame` to stop early.
 */
export async function readGrayFrames({
	file,
	start,
	end,
	maxSide = 640,
	signal,
	onFrame,
}: {
	file: File;
	start: number;
	end: number;
	maxSide?: number;
	signal?: AbortSignal;
	onFrame: (frame: GrayFrame) => Promise<boolean | void> | boolean | void;
}): Promise<void> {
	const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
	try {
		const track = await input.getPrimaryVideoTrack();
		if (!track || !(await track.canDecode())) throw new Error("This video can't be read.");
		const native = { width: track.displayWidth, height: track.displayHeight };
		const { width, height } = analysisSize({ ...native, maxSide });
		// Shrinking a lot in one draw skips pixels, which makes fine detail flicker and spoils sub-pixel
		// tracking. Going through twice the size first averages them.
		const steps = native.width >= width * 2 && native.height >= height * 2 ? 2 : 1;
		const sink = new CanvasSink(track, {
			width: width * steps,
			height: height * steps,
			fit: "fill",
			poolSize: 1,
		});
		const scratch = new OffscreenCanvas(width, height);
		const context = scratch.getContext("2d", { willReadFrequently: true });
		if (!context) throw new Error("No drawing surface.");

		const pause = createWorkSlices({ signal });
		for await (const { canvas, timestamp, duration } of sink.canvases(start, end)) {
			throwIfStopped(signal);
			context.drawImage(canvas, 0, 0, width, height);
			const gray = grayFromRgba({ rgba: context.getImageData(0, 0, width, height).data });
			if ((await onFrame({ time: timestamp, duration, gray, width, height })) === false) break;
			await pause();
		}
	} finally {
		input.dispose();
	}
}
