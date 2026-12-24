// What an export will look like: sizes, data rates and the ready-made presets.

import { type ExportCodec, type ExportFormat, type ExportQuality, isAudioOnly } from "./index";

export interface ExportSettings {
	format: ExportFormat;
	codec: ExportCodec;
	quality: ExportQuality;
	/** null keeps the project's own size. */
	shortSide: number | null;
	includeAudio: boolean;
}

export interface ExportPreset {
	id: string;
	name: string;
	detail: string;
	settings: ExportSettings;
	/** Canvas shape this is meant for, as width / height. */
	aspect?: number;
}

const video = (settings: Partial<ExportSettings>): ExportSettings => ({
	format: "mp4",
	codec: "avc",
	quality: "high",
	shortSide: null,
	includeAudio: true,
	...settings,
});

export const EXPORT_PRESETS: ExportPreset[] = [
	{ id: "standard", name: "Standard", detail: "Plays everywhere", settings: video({}) },
	{ id: "social", name: "TikTok, Reels, Shorts", detail: "1080p, H.264", settings: video({ shortSide: 1080 }), aspect: 9 / 16 },
	{ id: "youtube", name: "YouTube 4K", detail: "2160p, H.264", settings: video({ shortSide: 2160 }), aspect: 16 / 9 },
	{ id: "master", name: "Master copy", detail: "Highest quality, large", settings: video({ format: "mov", quality: "very_high" }) },
	{ id: "small", name: "Small file", detail: "720p, quick to send", settings: video({ shortSide: 720, quality: "medium" }) },
	{ id: "audio", name: "Audio only", detail: "WAV, full quality", settings: video({ format: "wav" }) },
];

export const DEFAULT_EXPORT_SETTINGS = EXPORT_PRESETS[0].settings;

export const FORMAT_CODECS: Record<ExportFormat, readonly ExportCodec[]> = {
	mp4: ["avc", "hevc", "av1"],
	mov: ["avc", "hevc"],
	webm: ["vp9", "av1"],
	m4a: [],
	wav: [],
};

export const CODEC_NAMES: Record<ExportCodec, string> = {
	avc: "H.264",
	hevc: "H.265 (HEVC)",
	av1: "AV1",
	vp9: "VP9",
};

export function codecFor({ format, codec }: { format: ExportFormat; codec?: ExportCodec }): ExportCodec {
	const allowed = FORMAT_CODECS[format];
	return codec && allowed.includes(codec) ? codec : (allowed[0] ?? "avc");
}

const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);

/** Video encoders only take even sizes. */
export function exportSize({
	canvas,
	shortSide,
}: {
	canvas: { width: number; height: number };
	shortSide?: number | null;
}): { width: number; height: number } {
	const scale = shortSide ? shortSide / Math.min(canvas.width, canvas.height) : 1;
	return { width: even(canvas.width * scale), height: even(canvas.height * scale) };
}

/** Mbit/s for H.264 at 1080p30. */
const BASE_MBPS: Record<ExportQuality, number> = { low: 4, medium: 8, high: 16, very_high: 45 };
/** How much data each codec needs for the same picture. */
const CODEC_COST: Record<ExportCodec, number> = { avc: 1, hevc: 0.65, vp9: 0.65, av1: 0.55 };

export function videoBitrate({
	width,
	height,
	fps,
	quality,
	codec,
}: {
	width: number;
	height: number;
	fps: number;
	quality: ExportQuality;
	codec: ExportCodec;
}): number {
	// Bigger pictures and more frames cost more, but less than in proportion.
	const size = ((width * height) / (1920 * 1080)) ** 0.8;
	const motion = (fps / 30) ** 0.6;
	return Math.round(BASE_MBPS[quality] * CODEC_COST[codec] * size * motion * 1_000_000);
}

export const audioBitrate = (quality: ExportQuality) =>
	({ low: 128_000, medium: 192_000, high: 256_000, very_high: 320_000 })[quality];

const WAV_BITRATE = 48_000 * 24 * 2;

export function estimateBytes({
	settings,
	size,
	fps,
	seconds,
}: {
	settings: Pick<ExportSettings, "format" | "codec" | "quality" | "includeAudio">;
	size: { width: number; height: number };
	fps: number;
	seconds: number;
}): number {
	const { format, quality, includeAudio } = settings;
	const picture = isAudioOnly(format) ? 0 : videoBitrate({ ...size, fps, quality, codec: codecFor(settings) });
	const sound = format === "wav" ? WAV_BITRATE : includeAudio || format === "m4a" ? audioBitrate(quality) : 0;
	return ((picture + sound) * seconds) / 8;
}

export function formatBytes(bytes: number): string {
	const megabytes = bytes / 1_000_000;
	if (megabytes < 1) return "under 1 MB";
	if (megabytes < 1000) return `${Math.round(megabytes)} MB`;
	return `${(megabytes / 1000).toFixed(1)} GB`;
}

export function formatRemaining(seconds: number): string {
	if (!Number.isFinite(seconds)) return "";
	if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s left`;
	const minutes = Math.round(seconds / 60);
	return minutes < 60 ? `${minutes} min left` : `${Math.floor(minutes / 60)} h ${minutes % 60} min left`;
}
