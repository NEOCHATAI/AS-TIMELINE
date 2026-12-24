// Small colour pictures of a clip, for looking at its colours.

import { ALL_FORMATS, BlobSource, CanvasSink, Input } from "mediabunny";
import type { EditorCore } from "@/core";
import type { MediaAsset } from "@/media/types";
import { getFileTimeAtClipTime } from "@/retime";
import type { ImageElement, VideoElement } from "@/timeline";
import { analysisSize } from "@/tracking/gray-frames";
import { createWorkSlices, throwIfStopped } from "@/tracking/work-slices";
import { TICKS_PER_SECOND } from "@/wasm";
import type { ColorFrame } from "./samples";

const MAX_SIDE = 160;

export interface Running {
	signal?: AbortSignal;
	onProgress?: (share: number) => void;
}

export function fileOf({ editor, mediaId }: { editor: EditorCore; mediaId: string }): MediaAsset {
	const asset = editor.media.getAssets().find(({ id }) => id === mediaId);
	if (asset?.nested) throw new Error("Open the compound clip and pick a clip inside it.");
	if (!asset?.file || asset.type === "audio") throw new Error("This clip's file is missing.");
	return asset;
}

/** Moments spread evenly over what the clip shows, in file seconds, in order. */
export function momentsOf({ clip, count }: { clip: VideoElement; count: number }): number[] {
	const seconds = Array.from({ length: count }, (_, i) => getFileTimeAtClipTime({ footage: clip, clipTime: (clip.duration * (i + 0.5)) / count }) / TICKS_PER_SECOND);
	return [...new Set(seconds.map((value) => Math.max(0, value)))].sort((a, b) => a - b);
}

/** Pictures of a video file at the given seconds, which must be in order. */
export async function readVideoFrames(options: { file: File; seconds: number[]; maxSide?: number } & Running): Promise<ColorFrame[]> {
	const frames: ColorFrame[] = [];
	await eachVideoFrame({ ...options, onFrame: ({ frame }) => void frames.push(frame) });
	return frames;
}

/** The same one by one, for many frames. `index` says which of the seconds a frame is for. */
export async function eachVideoFrame({
	file,
	seconds,
	maxSide = MAX_SIDE,
	onFrame,
	signal,
	onProgress,
}: { file: File; seconds: number[]; maxSide?: number; onFrame: (shown: { frame: ColorFrame; index: number }) => void } & Running): Promise<void> {
	const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
	try {
		const track = await input.getPrimaryVideoTrack();
		if (!track || !(await track.canDecode())) throw new Error("This video can't be read.");
		const size = analysisSize({ width: track.displayWidth, height: track.displayHeight, maxSide });
		// Through twice the size first, so fine patterns average out.
		const sink = new CanvasSink(track, { width: size.width * 2, height: size.height * 2, fit: "fill", poolSize: 1 });
		const pause = createWorkSlices({ signal });
		let index = 0;
		let found = 0;
		for await (const shown of sink.canvasesAtTimestamps(seconds)) {
			throwIfStopped(signal);
			if (shown) {
				onFrame({ frame: shrink({ picture: shown.canvas, ...size }), index });
				found++;
			}
			onProgress?.(++index / seconds.length);
			await pause();
		}
		if (found === 0) throw new Error("This video can't be read.");
	} finally {
		input.dispose();
	}
}

export async function readPicture({ file, maxSide = MAX_SIDE }: { file: Blob; maxSide?: number }): Promise<ColorFrame> {
	const picture = await createImageBitmap(file).catch(() => {
		throw new Error("This picture can't be read.");
	});
	try {
		return shrink({ picture, ...analysisSize({ width: picture.width, height: picture.height, maxSide }) });
	} finally {
		picture.close();
	}
}

/** Several frames of a video clip, or the one a picture has. */
export async function readClipFrames({
	editor,
	clip,
	count = 7,
	...running
}: { editor: EditorCore; clip: VideoElement | ImageElement; count?: number } & Running): Promise<ColorFrame[]> {
	const { file } = fileOf({ editor, mediaId: clip.mediaId });
	if (clip.type === "image") return [await readPicture({ file })];
	return readVideoFrames({ file, seconds: momentsOf({ clip, count }), ...running });
}

function shrink({ picture, width, height }: { picture: CanvasImageSource; width: number; height: number }): ColorFrame {
	const canvas = new OffscreenCanvas(width, height);
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) throw new Error("No drawing surface.");
	context.imageSmoothingQuality = "high";
	context.drawImage(picture, 0, 0, width, height);
	return { width, height, rgba: context.getImageData(0, 0, width, height).data };
}
