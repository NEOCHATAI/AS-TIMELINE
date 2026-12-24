import {
	AudioBufferSource,
	BufferTarget,
	CanvasSource,
	canEncodeVideo,
	MovOutputFormat,
	Mp4OutputFormat,
	Output,
	type OutputFormat,
	StreamTarget,
	type StreamTargetChunk,
	WavOutputFormat,
	WebMOutputFormat,
} from "mediabunny";
import type { FrameRate } from "opencut-wasm";
import { type ExportCodec, type ExportFormat, type ExportQuality, isAudioOnly } from "@/export";
import { audioBitrate, codecFor, videoBitrate } from "@/export/settings";
import { frameRateToFloat } from "@/fps/utils";
import { TICKS_PER_SECOND } from "@/wasm";
import { CanvasRenderer } from "./canvas-renderer";
import type { RootNode } from "./nodes/root-node";

const WRITE_CHUNK_BYTES = 8 * 1024 * 1024;

export interface SceneExport {
	/** Size the scene is laid out in. */
	canvas: { width: number; height: number };
	/** Size of the finished video. */
	size: { width: number; height: number };
	fps: FrameRate;
	format: ExportFormat;
	codec?: ExportCodec;
	quality: ExportQuality;
	/** Timeline ticks. */
	start: number;
	end: number;
	scene: RootNode;
	audio: AudioBuffer | null;
	destination?: WritableStream<StreamTargetChunk>;
	onProgress: (progress: number) => void;
	isCancelled: () => boolean;
}

function outputFormat(format: ExportFormat): OutputFormat {
	switch (format) {
		case "webm":
			return new WebMOutputFormat();
		case "mov":
			return new MovOutputFormat();
		case "wav":
			return new WavOutputFormat();
		default:
			return new Mp4OutputFormat();
	}
}

/** The graphics card encodes several times faster; use it whenever it can take the job. */
async function pickAcceleration(options: { codec: ExportCodec; width: number; height: number; bitrate: number }) {
	const { codec, ...rest } = options;
	for (const hardwareAcceleration of ["prefer-hardware", "no-preference"] as const) {
		if (await canEncodeVideo(codec, { ...rest, hardwareAcceleration })) return hardwareAcceleration;
	}
	return null;
}

async function pickAudioCodec({ format, audio, bitrate }: { format: ExportFormat; audio: AudioBuffer; bitrate: number }) {
	if (format === "wav") return "pcm-s24" as const;
	if (format === "webm") return "opus" as const;
	const { supported } = await AudioEncoder.isConfigSupported({
		codec: "mp4a.40.2",
		sampleRate: audio.sampleRate,
		numberOfChannels: audio.numberOfChannels,
		bitrate,
	});
	return supported ? ("aac" as const) : ("opus" as const);
}

/** Renders a scene to a file. Resolves to null when cancelled. */
export async function exportScene({
	canvas,
	size,
	fps,
	format,
	codec: wantedCodec,
	quality,
	start,
	end,
	scene,
	audio,
	destination,
	onProgress,
	isCancelled,
}: SceneExport): Promise<{ buffer: ArrayBuffer | null } | null> {
	const target = destination
		? new StreamTarget(destination, { chunked: true, chunkSize: WRITE_CHUNK_BYTES })
		: new BufferTarget();
	const output = new Output({ format: outputFormat(format), target });
	const hasPicture = !isAudioOnly(format);
	const frameRate = frameRateToFloat(fps);

	let picture: CanvasSource | null = null;
	let renderer: CanvasRenderer | null = null;
	let scaled: OffscreenCanvasRenderingContext2D | null = null;
	if (hasPicture) {
		renderer = new CanvasRenderer({ ...canvas, fps });
		const codec = codecFor({ format, codec: wantedCodec });
		const bitrate = videoBitrate({ ...size, fps: frameRate, quality, codec });
		const hardwareAcceleration = await pickAcceleration({ codec, ...size, bitrate });
		if (!hardwareAcceleration) {
			throw new Error(`This computer can't make ${size.width} × ${size.height} video with that codec. Try H.264 or a smaller size.`);
		}
		const source = renderer.getOutputCanvas();
		const isScaled = size.width !== canvas.width || size.height !== canvas.height;
		if (isScaled) {
			scaled = new OffscreenCanvas(size.width, size.height).getContext("2d", { alpha: false });
			if (scaled) scaled.imageSmoothingQuality = "high";
		}
		picture = new CanvasSource(scaled?.canvas ?? source, { codec, bitrate, hardwareAcceleration, keyFrameInterval: 2 });
		output.addVideoTrack(picture, { frameRate });
	}

	let sound: AudioBufferSource | null = null;
	if (audio) {
		const bitrate = audioBitrate(quality);
		sound = new AudioBufferSource({ codec: await pickAudioCodec({ format, audio, bitrate }), bitrate });
		output.addAudioTrack(sound);
	}
	if (!picture && !sound) throw new Error("There is no sound on the timeline to export.");

	try {
		await output.start();

		// Sound goes in alongside the picture, a second at a time, so the file is
		// interleaved and nothing piles up in memory.
		const second = audio?.sampleRate ?? 0;
		const soundSeconds = audio ? Math.ceil(audio.length / second) : 0;
		let nextSecond = 0;
		const addSoundUntil = async (seconds: number) => {
			while (audio && sound && nextSecond < soundSeconds && nextSecond <= seconds) {
				await sound.add(sliceAudio(audio, nextSecond * second, second));
				nextSecond++;
			}
		};

		if (picture && renderer) {
			const ticksPerFrame = (TICKS_PER_SECOND * fps.denominator) / fps.numerator;
			const frameCount = Math.max(1, Math.round((end - start) / ticksPerFrame));
			const source = renderer.getOutputCanvas();
			for (let frame = 0; frame < frameCount; frame++) {
				if (isCancelled()) {
					await output.cancel();
					return null;
				}
				await renderer.render({ node: scene, time: Math.round(start + frame * ticksPerFrame) });
				scaled?.drawImage(source, 0, 0, size.width, size.height);
				await picture.add(frame / frameRate, 1 / frameRate);
				await addSoundUntil(frame / frameRate + 1);
				onProgress((frame + 1) / frameCount);
			}
			picture.close();
		}
		for (; nextSecond < soundSeconds; ) {
			if (isCancelled()) {
				await output.cancel();
				return null;
			}
			await addSoundUntil(nextSecond);
			if (!picture) onProgress(nextSecond / soundSeconds);
		}
		sound?.close();
		await output.finalize();
		onProgress(1);
		return { buffer: target instanceof BufferTarget ? target.buffer : null };
	} catch (error) {
		if (output.state !== "canceled" && output.state !== "finalized") await output.cancel().catch(() => {});
		throw error;
	}
}

function sliceAudio(audio: AudioBuffer, from: number, length: number): AudioBuffer {
	const part = new AudioBuffer({
		length: Math.min(length, audio.length - from),
		numberOfChannels: audio.numberOfChannels,
		sampleRate: audio.sampleRate,
	});
	for (let channel = 0; channel < audio.numberOfChannels; channel++) {
		part.copyToChannel(audio.getChannelData(channel).subarray(from, from + part.length), channel);
	}
	return part;
}
