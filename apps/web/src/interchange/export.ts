import type { Bookmark, SceneTracks } from "@/timeline";
import { fromSceneTracks, type ElementDefaults } from "./from-scene";
import { safeFileName } from "./package/project-package";
import { joinPath } from "./paths";
import { secondsToTicks } from "./time";
import type { ExchangeFormat, ExchangeMedia, ExchangeMediaKind, ExchangeRate, ExchangeSize } from "./types";
import { Warnings } from "./warnings";
import { FORMAT_FILES, writeTimeline } from "./write";

/** The parts of a project an export needs. A TProject fits. */
export interface ExportProject {
	metadata: { name: string };
	settings: { fps: ExchangeRate; canvasSize: ExchangeSize };
}

/** The parts of a media asset an export needs. A MediaAsset fits. */
export interface ExportAsset {
	id: string;
	name: string;
	type: ExchangeMediaKind;
	width?: number;
	height?: number;
	/** Seconds. */
	duration?: number;
	hasAudio?: boolean;
}

/** What only opening the file can tell. */
export interface MediaFacts {
	rate?: ExchangeRate;
	audioChannels?: number;
	sampleRate?: number;
	/** Seconds, exact. */
	duration?: number;
}

export interface ExportOptions {
	bookmarks?: Bookmark[];
	/** Where the media is on disk, written in front of each file name. */
	mediaFolder?: string;
	/** File names inside that folder, by media id, when they differ. */
	mediaNames?: Map<string, string>;
	facts?: Map<string, MediaFacts>;
	defaults?: ElementDefaults;
	/** 29.97 and 59.94 only. On unless turned off. */
	dropFrame?: boolean;
}

export interface ExportedTimeline {
	filename: string;
	text: string;
	mimeType: string;
	warnings: string[];
}

function describeAsset({
	asset,
	options,
}: {
	asset: ExportAsset;
	options: ExportOptions;
}): ExchangeMedia {
	const facts = options.facts?.get(asset.id);
	const seconds = facts?.duration ?? asset.duration;
	const isImage = asset.type === "image";
	const silent = asset.hasAudio === false || isImage;
	return {
		id: asset.id,
		name: asset.name,
		kind: asset.type,
		path: joinPath({
			folder: options.mediaFolder,
			name: options.mediaNames?.get(asset.id) ?? asset.name,
		}),
		duration: seconds && !isImage ? secondsToTicks(seconds) : undefined,
		timecodeStart: isImage ? undefined : 0,
		rate: asset.type === "video" ? facts?.rate : undefined,
		size:
			asset.width && asset.height && asset.type !== "audio"
				? { width: asset.width, height: asset.height }
				: undefined,
		audioChannels: silent ? 0 : (facts?.audioChannels ?? 2),
		sampleRate: silent ? undefined : (facts?.sampleRate ?? 48_000),
	};
}

export function exportTimeline({
	format,
	project,
	tracks,
	mediaAssets,
	options = {},
}: {
	format: ExchangeFormat;
	project: ExportProject;
	tracks: SceneTracks;
	mediaAssets: ExportAsset[];
	options?: ExportOptions;
}): ExportedTimeline {
	const warnings = new Warnings();
	const { name } = project.metadata;
	// Captions and chapters only take text and times: no point listing effects.
	const isTextOnly = format === "srt" || format === "vtt" || format === "chapters";
	const timeline = fromSceneTracks({
		name,
		rate: project.settings.fps,
		dropFrame: options.dropFrame,
		canvasSize: project.settings.canvasSize,
		tracks,
		bookmarks: options.bookmarks,
		media: mediaAssets.map((asset) => describeAsset({ asset, options })),
		defaults: options.defaults,
		warnings: isTextOnly ? new Warnings() : warnings,
	});
	const text = writeTimeline({ format, timeline, warnings });
	const { extension, mimeType } = FORMAT_FILES[format];
	const suffix = format === "chapters" ? " chapters" : "";
	return {
		filename: `${safeFileName(`${name || "Timeline"}${suffix}.${extension}`)}`,
		text,
		mimeType,
		warnings: warnings.list(),
	};
}
