// What an agent uses to see: timed frames laid out on one sheet, of the edit or
// of a source file, plus shot changes and a transcript.

import { ALL_FORMATS, BlobSource, CanvasSink, Input } from "mediabunny";
import { findScenes } from "@/analysis/find-scenes";
import type { EditorCore } from "@/core";
import { describeAudio, renderMix, renderSpectrogram } from "@/audio-fx/ear";
import { decodeAudioToFloat32 } from "@/media/audio";
import { extractTimelineAudio } from "@/media/mediabunny";
import type { MediaAsset } from "@/media/types";
import { CanvasRenderer } from "@/services/renderer/canvas-renderer";
import { buildScene } from "@/services/renderer/scene-builder";
import { transcriptionService } from "@/services/transcription/service";
import { DEFAULT_TRANSCRIPTION_SAMPLE_RATE } from "@/transcription/audio";
import type { TranscriptionLanguage, TranscriptionModelId } from "@/transcription/types";
import { type MediaTime, mediaTimeFromSeconds } from "@/wasm";

const MAX_FRAMES = 36;
const MAX_SOUND_SECONDS = 60;
const SOUND_SAMPLE_RATE = 24_000;
const round = (value: number) => Math.round(value * 100) / 100;

function sampleTimes({ start, end, frames }: { start: number; end: number; frames: number }) {
	const count = Math.max(1, Math.min(MAX_FRAMES, frames));
	// The middle of each slice, so the first and last frame aren't wasted on edges.
	return Array.from({ length: count }, (_, index) => start + ((index + 0.5) * (end - start)) / count);
}

class Sheet {
	private readonly canvas = document.createElement("canvas");
	private readonly context: CanvasRenderingContext2D;
	private readonly columns: number;
	private readonly cell: { width: number; height: number };
	private index = 0;

	constructor({ count, aspect, width }: { count: number; aspect: number; width: number }) {
		this.columns = Math.min(count, Math.max(1, Math.round(Math.sqrt((count * 1.5) / aspect))));
		const cellWidth = Math.floor((width - 6) / this.columns) - 6;
		this.cell = { width: cellWidth, height: Math.round(cellWidth / aspect) };
		this.canvas.width = this.columns * (cellWidth + 6) + 6;
		this.canvas.height = Math.ceil(count / this.columns) * (this.cell.height + 24) + 6;
		this.context = this.canvas.getContext("2d") as CanvasRenderingContext2D;
		this.context.fillStyle = "#16171a";
		this.context.fillRect(0, 0, this.canvas.width, this.canvas.height);
		this.context.font = "600 13px sans-serif";
	}

	add(picture: CanvasImageSource, seconds: number) {
		const x = 6 + (this.index % this.columns) * (this.cell.width + 6);
		const y = 6 + Math.floor(this.index / this.columns) * (this.cell.height + 24);
		this.context.fillStyle = "#ffd60a";
		this.context.fillText(`${seconds.toFixed(2)}s`, x + 2, y + 13);
		this.context.drawImage(picture, x, y + 18, this.cell.width, this.cell.height);
		this.index++;
	}

	result() {
		return { base64: this.canvas.toDataURL("image/jpeg", 0.86).split(",")[1], mimeType: "image/jpeg" };
	}
}

/** Frames of the edit exactly as they would export. */
export async function watchTimeline({
	editor,
	start,
	end,
	frames = 12,
	width = 1500,
}: {
	editor: EditorCore;
	start: number;
	end: number;
	frames?: number;
	width?: number;
}) {
	const project = editor.project.getActive();
	const { canvasSize, fps, background } = project.settings;
	const times = sampleTimes({ start, end, frames });
	const sheet = new Sheet({ count: times.length, aspect: canvasSize.width / canvasSize.height, width });
	const node = buildScene({
		tracks: editor.scenes.getActiveScene().tracks,
		mediaAssets: editor.media.getAssets(),
		duration: editor.timeline.getTotalDuration(),
		canvasSize,
		background,
	});
	const renderer = new CanvasRenderer({ ...canvasSize, fps });
	const picture = document.createElement("canvas");
	picture.width = canvasSize.width;
	picture.height = canvasSize.height;
	for (const seconds of times) {
		await renderer.renderToCanvas({
			node,
			time: Math.min(mediaTimeFromSeconds({ seconds }), editor.timeline.getLastFrameTime()) as MediaTime,
			targetCanvas: picture,
		});
		sheet.add(picture, seconds);
	}
	return { start: round(start), end: round(end), times: times.map(round), ...sheet.result() };
}

/** Frames of an imported file, before any editing. */
export async function watchMedia({
	asset,
	start = 0,
	end,
	frames = 12,
	width = 1500,
	withScenes = false,
}: {
	asset: MediaAsset;
	start?: number;
	end?: number;
	frames?: number;
	width?: number;
	withScenes?: boolean;
}) {
	if (asset.nested) throw new Error(`${asset.name} is a compound clip, not a file. Look at the timeline instead.`);
	if (asset.type !== "video") throw new Error(`${asset.name} is not a video.`);
	const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(asset.file) });
	try {
		const track = await input.getPrimaryVideoTrack();
		if (!track || !(await track.canDecode())) throw new Error("This video can't be read.");
		const length = await track.computeDuration();
		const last = Math.min(end ?? length, length);
		if (last <= start) throw new Error(`Nothing between ${start}s and ${last}s; the file is ${round(length)}s long.`);
		const times = sampleTimes({ start, end: last, frames });
		const sheet = new Sheet({ count: times.length, aspect: track.displayWidth / track.displayHeight, width });
		const sink = new CanvasSink(track, { height: 360, poolSize: 1 });
		let index = 0;
		for await (const wrapped of sink.canvasesAtTimestamps(times)) {
			if (wrapped) sheet.add(wrapped.canvas, times[index]);
			index++;
		}
		return {
			name: asset.name,
			duration: round(length),
			times: times.map(round),
			...(withScenes ? { shotChanges: (await findScenes({ file: asset.file, start, end: last })).map(round) } : {}),
			...sheet.result(),
		};
	} finally {
		input.dispose();
	}
}

/** What is said on the timeline, sentence by sentence, with a time for every word. */
export async function transcribeTimeline({
	editor,
	language,
	model,
	withWords = false,
}: {
	editor: EditorCore;
	language?: TranscriptionLanguage;
	model?: TranscriptionModelId;
	withWords?: boolean;
}) {
	const audioBlob = await extractTimelineAudio({
		tracks: editor.scenes.getActiveScene().tracks,
		mediaAssets: editor.media.getAssets(),
		totalDuration: editor.timeline.getTotalDuration(),
	});
	const { samples } = await decodeAudioToFloat32({ audioBlob, sampleRate: DEFAULT_TRANSCRIPTION_SAMPLE_RATE });
	const result = await transcriptionService.transcribe({ audioData: samples, language, modelId: model });
	return {
		text: result.text.trim(),
		sentences: result.segments.map(({ text, start, end, words }) => ({
			text,
			start: round(start),
			end: round(end),
			...(withWords ? { words: words?.map((word) => [word.text, round(word.start), round(word.end)]) } : {}),
		})),
		segments: result.segments,
	};
}

async function toBase64(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
	const reader = new FileReader();
	return new Promise((resolve, reject) => {
		reader.onload = () => resolve((reader.result as string).split(",")[1]);
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(new Blob([bytes]));
	});
}

/** The mix as a picture and in numbers, plus the sound itself for models that can hear. */
export async function listenToTimeline({
	start,
	end,
	withSound = false,
}: {
	start?: number;
	end?: number;
	withSound?: boolean;
}) {
	const description = await describeAudio({ start, end });
	const range = { start: description.start, end: description.end };
	const media = [
		{ base64: await toBase64(await renderSpectrogram({ ...range, width: 1400, height: 520 })), mimeType: "image/png" },
	];
	if (!withSound) return { ...description, media };

	const soundEnd = Math.min(range.end, range.start + MAX_SOUND_SECONDS);
	const wav = await renderMix({ start: range.start, end: soundEnd, sampleRate: SOUND_SAMPLE_RATE, channels: 1 });
	media.push({ base64: await toBase64(wav), mimeType: "audio/wav" });
	return { ...description, media, sound: { start: range.start, end: soundEnd } };
}
