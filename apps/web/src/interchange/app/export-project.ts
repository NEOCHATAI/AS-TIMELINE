import { EditorCore } from "@/core";
import type { MediaAsset } from "@/media/types";
import { flatten } from "@/nested/flatten";
import type { SceneTracks } from "@/timeline";
import { exportTimeline, type ExportedTimeline } from "../export";
import { uniqueNames } from "../package/project-package";
import { createZipWriter } from "../package/zip-writer";
import { fileExtension } from "../paths";
import type { ExchangeFormat } from "../types";
import { elementDefaults } from "./defaults";
import { readMediaFacts } from "./media-facts";
import { saveFile, type SavedFile } from "./save-file";

export interface TimelineExportOptions {
	format: ExchangeFormat;
	/** The folder the original media is in, if the other editor should look there. */
	mediaFolder?: string;
}

export function mediaIdsIn(tracks: SceneTracks): Set<string> {
	const ids = new Set<string>();
	for (const track of [tracks.main, ...tracks.overlay, ...tracks.audio]) {
		for (const element of track.elements) {
			if ("mediaId" in element && element.mediaId) ids.add(element.mediaId);
		}
	}
	return ids;
}

function usedMedia(tracks: SceneTracks): MediaAsset[] {
	const ids = mediaIdsIn(tracks);
	return EditorCore.getInstance()
		.media.getAssets()
		.filter(({ id }) => ids.has(id));
}

/** The open timeline without compound clips, which other editors can't read. */
function flatTimeline() {
	const editor = EditorCore.getInstance();
	return flatten({ tracks: editor.scenes.getActiveScene().tracks, assets: editor.media.getAssets() });
}

/** The open timeline as another editor's file, without saving it anywhere. */
export async function exportOpenTimeline({
	format,
	mediaFolder,
	mediaNames,
}: TimelineExportOptions & { mediaNames?: Map<string, string> }): Promise<ExportedTimeline> {
	const editor = EditorCore.getInstance();
	const { bookmarks } = editor.scenes.getActiveScene();
	const { tracks, warnings } = flatTimeline();
	const mediaAssets = usedMedia(tracks);
	const needsFacts = format === "otio" || format === "fcp7xml" || format === "fcpxml" || format === "edl";
	const exported = exportTimeline({
		format,
		project: editor.project.getActive(),
		tracks,
		mediaAssets,
		options: {
			bookmarks,
			mediaFolder,
			mediaNames,
			facts: needsFacts ? await readMediaFacts(mediaAssets) : undefined,
			defaults: elementDefaults(),
		},
	});
	return { ...exported, warnings: [...warnings, ...exported.warnings] };
}

export interface SavedTimeline {
	/** Null when the person changes their mind about where to save. */
	file: SavedFile | null;
	warnings: string[];
}

export async function saveTimeline(options: TimelineExportOptions): Promise<SavedTimeline> {
	const { filename, text, warnings } = await exportOpenTimeline(options);
	const extension = fileExtension(filename);
	const file = await saveFile({
		name: filename.slice(0, -extension.length - 1),
		extension,
		write: async (sink) => sink.write(new TextEncoder().encode(text)),
	});
	return { file, warnings };
}

/** The timeline and its media in one zip, ready to unpack next to each other. */
export async function saveTimelineWithMedia({
	format,
	onProgress,
	signal,
}: {
	format: ExchangeFormat;
	onProgress?: (share: number) => void;
	signal?: AbortSignal;
}): Promise<SavedTimeline> {
	const editor = EditorCore.getInstance();
	const media = usedMedia(flatTimeline().tracks);
	const names = uniqueNames(media.map(({ name }) => name));
	const { filename, text, warnings } = await exportOpenTimeline({
		format,
		mediaNames: new Map(media.map(({ id }, index) => [id, names[index]])),
	});
	const total = media.reduce((sum, { file }) => sum + file.size, 0);
	let done = 0;
	const file = await saveFile({
		name: `${editor.project.getActive().metadata.name} with media`,
		extension: "zip",
		write: async (sink) => {
			const zip = createZipWriter({ sink });
			await zip.add({ name: filename, data: text, signal });
			for (const [index, asset] of media.entries()) {
				await zip.add({
					name: names[index],
					data: asset.file,
					modified: new Date(asset.file.lastModified),
					signal,
					onBytes: (count) => {
						done += count;
						onProgress?.(done / total);
					},
				});
			}
			await zip.finish();
		},
	});
	return { file, warnings };
}
