import type { StreamTargetChunk } from "mediabunny";
import type { FrameRate } from "opencut-wasm";
import type { MediaTime } from "@/wasm";

export const EXPORT_FORMAT_VALUES = ["mp4", "mov", "webm", "m4a", "wav"] as const;
export type ExportFormat = (typeof EXPORT_FORMAT_VALUES)[number];

export const EXPORT_CODEC_VALUES = ["avc", "hevc", "av1", "vp9"] as const;
export type ExportCodec = (typeof EXPORT_CODEC_VALUES)[number];

export const EXPORT_QUALITY_VALUES = ["low", "medium", "high", "very_high"] as const;
export type ExportQuality = (typeof EXPORT_QUALITY_VALUES)[number];

export interface ExportOptions {
	format: ExportFormat;
	quality: ExportQuality;
	/** Default: the most compatible one the format takes. */
	codec?: ExportCodec;
	/** Length of the shorter side in pixels. Default: the project's own size. */
	shortSide?: number;
	fps?: FrameRate;
	includeAudio?: boolean;
	/** Part of the timeline to export. Default: all of it. */
	range?: { start: MediaTime; end: MediaTime };
	/**
	 * Receives the file piece by piece, so length isn't limited by memory.
	 * Without it the finished file comes back as a buffer.
	 */
	destination?: WritableStream<StreamTargetChunk>;
}

export interface ExportResult {
	success: boolean;
	buffer?: ArrayBuffer;
	error?: string;
	cancelled?: boolean;
}

export interface ExportState {
	isExporting: boolean;
	progress: number;
	result: ExportResult | null;
}

const MIME_TYPES: Record<ExportFormat, string> = {
	mp4: "video/mp4",
	mov: "video/quicktime",
	webm: "video/webm",
	m4a: "audio/mp4",
	wav: "audio/wav",
};

export const isAudioOnly = (format: ExportFormat) => format === "wav" || format === "m4a";

export function getExportMimeType({ format }: { format: ExportFormat }): string {
	return MIME_TYPES[format];
}

export function getExportFileExtension({ format }: { format: ExportFormat }): string {
	return `.${format}`;
}

export function downloadBuffer({
	buffer,
	filename,
	mimeType,
}: {
	buffer: ArrayBuffer;
	filename: string;
	mimeType: string;
}): void {
	const blob = new Blob([buffer], { type: mimeType });
	const url = URL.createObjectURL(blob);
	const downloadLink = document.createElement("a");
	downloadLink.href = url;
	downloadLink.download = filename;
	document.body.appendChild(downloadLink);
	downloadLink.click();
	document.body.removeChild(downloadLink);
	URL.revokeObjectURL(url);
}
