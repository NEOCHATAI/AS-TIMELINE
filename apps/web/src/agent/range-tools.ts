// Agent tools for the marked part, for putting parts of files on the timeline,
// for media folders, and for saving frames and GIFs.

import type { saveFile } from "@/interchange/app/save-file";
import { createMediaFolder, deleteMediaFolder, moveToMediaFolder, renameMediaFolder } from "@/media-folders/actions";
import { clearMarks, cutPart, markRange } from "@/range/actions";
import { type PlaceMode, placeSource } from "@/source-viewer/actions";
import { exportGif, type StillFormat, saveFrame } from "@/stills/actions";
import { useGifExport } from "@/stills/gif/store";
import { type AsHost, getHost } from "./host";
import { core, describeClipById, describeFolders, describeTimeline, type Handler, handler, requireProject, toSeconds, toTime } from "./project-access";

/** Writes to the file the shell opened, instead of asking the person where to save. */
function saveTo({ host, token }: { host: AsHost; token: string }): typeof saveFile {
	return async ({ name, write }) => {
		let end = 0;
		const put = async ({ position, bytes }: { position: number; bytes: Uint8Array<ArrayBuffer> }) => {
			await host.export.write(token, bytes.slice().buffer, position);
			end = Math.max(end, position + bytes.length);
		};
		await write({ write: (bytes) => put({ position: end, bytes }), patch: put });
		return { name, path: null };
	};
}

function requireHost(): AsHost {
	const host = getHost();
	if (!host) throw new Error("Saving files is only available in the desktop app.");
	return host;
}

const time = (seconds?: number) => (seconds === undefined ? undefined : toTime(seconds));

/** A part of the timeline from seconds; without an end it goes on to the last clip. */
function partOf({ start = 0, end }: { start?: number; end?: number }) {
	const total = core().timeline.getTotalDuration();
	const range = { start: toTime(start), end: end === undefined ? total : toTime(end) };
	if (range.end <= range.start) throw new Error("end must come after start.");
	return range;
}

export const rangeHandlers: Record<string, Handler> = {
	mark_range: handler<{ start?: number; end?: number }>(({ start, end }) => {
		requireProject();
		if (start === undefined && end === undefined) clearMarks({ editor: core() });
		else markRange({ editor: core(), ...partOf({ start, end }) });
		return describeTimeline();
	}),

	cut_range: handler<{ start: number; end: number; closeGap?: boolean }>(({ start, end, closeGap = true }) => {
		requireProject();
		cutPart({ editor: core(), range: partOf({ start, end }), closeGap });
		return describeTimeline();
	}),

	place_media: handler<{ mediaId: string; from?: number; to?: number; mode: PlaceMode; time?: number }>(
		({ mediaId, from, to, mode, time: at }) => {
			requireProject();
			const { elementId } = placeSource({ editor: core(), assetId: mediaId, from: time(from), to: time(to), mode, time: time(at) });
			return describeClipById(elementId);
		},
	),

	organize_media: handler<{ action: "create" | "rename" | "move" | "delete"; folderId?: string; name?: string; mediaIds?: string[] }>(
		({ action, folderId, name, mediaIds = [] }) => {
			requireProject();
			const editor = core();
			if (action === "create") {
				const id = createMediaFolder({ editor, name, assetIds: mediaIds });
				return { id, folders: describeFolders() };
			}
			if (action === "move") {
				moveToMediaFolder({ editor, assetIds: mediaIds, folderId: folderId ?? null });
				return { folders: describeFolders() };
			}
			if (!folderId) throw new Error("Pass the folderId. get_timeline lists the folders.");
			if (action === "delete") deleteMediaFolder({ editor, folderId });
			else if (name) renameMediaFolder({ editor, folderId, name });
			else throw new Error("Pass the new name.");
			return { folders: describeFolders() };
		},
	),

	save_frame: handler<{ exportToken: string; format: StillFormat; time?: number }>(async ({ exportToken, format, time: at }) => {
		const { canvasSize } = requireProject().settings;
		const editor = core();
		requireFreeRenderer();
		await saveFrame({ editor, format, time: time(at), save: saveTo({ host: requireHost(), token: exportToken }) });
		return { time: at ?? toSeconds(editor.playback.getCurrentTime()), width: canvasSize.width, height: canvasSize.height };
	}),

	export_gif: handler<{ exportToken: string; width?: number; fps?: number; start?: number; end?: number }>(
		async ({ exportToken, width = 480, fps = 15, start, end }) => {
			requireProject();
			requireFreeRenderer();
			const save = saveTo({ host: requireHost(), token: exportToken });
			const range = partOf({ start, end });
			const stop = new AbortController();
			// The export panel shows it, and can stop it, like one the person started.
			useGifExport.setState({ progress: 0, stop: () => stop.abort() });
			try {
				const onProgress = (progress: number) => useGifExport.setState({ progress });
				const saved = await exportGif({ editor: core(), width, fps, range, save, onProgress, signal: stop.signal });
				if (!saved) throw new Error("The person stopped it.");
				return { width, fps, duration: toSeconds(range.end) - toSeconds(range.start) };
			} finally {
				useGifExport.setState({ progress: null, stop: () => {} });
			}
		},
	),
};

/** Exports and GIFs are drawn on one shared canvas, so only one can run. */
export function requireFreeRenderer(): void {
	if (core().project.getExportState().isExporting) throw new Error("An export is running. Try again when it is finished.");
	if (useGifExport.getState().progress !== null) throw new Error("A GIF is being made. Try again when it is finished.");
}
