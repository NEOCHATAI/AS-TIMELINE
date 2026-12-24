import { formatTimecode } from "opencut-wasm";
import type { EditorCore } from "@/core";
import { type SavedFile, saveFile } from "@/interchange/app/save-file";
import type { TimeRange } from "@/range/marks";
import { frameTap } from "@/services/renderer/frame-tap";
import { clampMediaTime, type MediaTime, minMediaTime, ZERO_MEDIA_TIME } from "@/wasm";
import { openPictures } from "./draw";
import { CancelledError, makeGif } from "./gif/make-gif";
import { gifSize, MAX_GIF_FPS } from "./gif/settings";

export type StillFormat = "png" | "jpg";

/** Where the file goes. Asks the person, unless a caller that already knows brings its own. */
type Save = typeof saveFile;

const JPG_QUALITY = 0.95;

/** Saves the frame at the playhead, or at `time`, in full project size. Null when the person cancels. */
export async function saveFrame({
	editor,
	format = "png",
	time,
	save = saveFile,
}: {
	editor: EditorCore;
	format?: StillFormat;
	time?: MediaTime;
	save?: Save;
}): Promise<SavedFile | null> {
	requireReady({ editor });
	const { settings, metadata } = editor.project.getActive();
	const at = clampMediaTime({
		time: time ?? editor.playback.getCurrentTime(),
		min: ZERO_MEDIA_TIME,
		max: editor.timeline.getLastFrameTime(),
	});
	editor.playback.pause();
	const { canvas } = await openPictures({ editor, size: settings.canvasSize })(at).finally(redrawPreview);
	const blob = await canvas.convertToBlob(
		format === "png" ? { type: "image/png" } : { type: "image/jpeg", quality: JPG_QUALITY },
	);
	const timecode = formatTimecode({ time: at, format: "HH:MM:SS:FF", rate: settings.fps }) ?? "";
	return save({
		name: `${metadata.name} ${timecode.replaceAll(":", "-")}`,
		extension: format,
		write: async (sink) => sink.write(new Uint8Array(await blob.arrayBuffer())),
	});
}

export interface SavedGif extends SavedFile {
	bytes: number;
}

/** Saves the timeline, or part of it, as an animated GIF. Null when it was cancelled. */
export async function exportGif({
	editor,
	width,
	fps,
	range,
	onProgress,
	signal,
	save = saveFile,
}: {
	editor: EditorCore;
	/** In pixels. The height follows from the project. */
	width: number;
	/** Pictures per second. */
	fps: number;
	range?: TimeRange;
	/** From 0 to 1. */
	onProgress?: (progress: number) => void;
	signal?: AbortSignal;
	save?: Save;
}): Promise<SavedGif | null> {
	requireReady({ editor });
	if (!(fps > 0 && fps <= MAX_GIF_FPS)) throw new Error(`Choose between 1 and ${MAX_GIF_FPS} pictures per second.`);
	const { settings, metadata } = editor.project.getActive();
	const size = gifSize({ canvas: settings.canvasSize, width });
	const duration = editor.timeline.getTotalDuration();
	const start = range?.start ?? ZERO_MEDIA_TIME;
	const end = minMediaTime({ a: range?.end ?? duration, b: duration });
	if (end <= start) throw new Error("There is nothing in that part of the timeline.");

	editor.playback.pause();
	let bytes = 0;
	try {
		const saved = await save({
			name: metadata.name,
			extension: "gif",
			write: async (sink) => {
				const picture = openPictures({ editor, size });
				await makeGif({
					size,
					range: { start, end },
					fps,
					draw: async (time) => (await picture(time)).context.getImageData(0, 0, size.width, size.height).data,
					write: async (part) => {
						bytes += part.length;
						await sink.write(part);
					},
					onProgress,
					signal,
				});
			},
		});
		return saved && { ...saved, bytes };
	} catch (error) {
		if (error instanceof CancelledError) return null;
		throw error;
	} finally {
		redrawPreview();
	}
}

/** Everything is drawn on one shared canvas, which now shows something else. */
function redrawPreview(): void {
	frameTap.requestFrame();
}

function requireReady({ editor }: { editor: EditorCore }): void {
	if (editor.timeline.getTotalDuration() <= ZERO_MEDIA_TIME) throw new Error("Add something to the timeline first.");
	// A second picture on the shared canvas could end up in the video.
	if (editor.project.getExportState().isExporting) throw new Error("Wait until the video export is finished.");
}
