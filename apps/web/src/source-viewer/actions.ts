import { AddTrackCommand, BatchCommand, type Command, InsertElementCommand, UpdateProjectSettingsCommand } from "@/commands";
import type { EditorCore } from "@/core";
import { floatToFrameRate } from "@/fps/utils";
import type { MediaAsset } from "@/media/types";
import type { TProjectSettings } from "@/project/types";
import { ChangeTimelineCommand } from "@/range/command";
import type { ElementRef } from "@/timeline";
import type { MediaDropPlace } from "@/timeline/drag";
import { isTrackFree } from "@/timeline/is-track-free";
import { type MediaTime, roundFrameTime, roundMediaTime } from "@/wasm";
import { buildSourceClip } from "./build-clip";
import { type PlaceMode, placeClip, pushBookmarks } from "./place-clip";
import { useSourceViewer } from "./store";

export type { PlaceMode };

/** Part of a file: where it starts and stops in the file. Without them it is the whole file. */
export interface SourcePart {
	assetId: string;
	from?: MediaTime;
	to?: MediaTime;
}

export function openInSourceViewer({ editor, assetId }: { editor: EditorCore; assetId: string }): void {
	requireFile({ editor, assetId });
	editor.playback.pause();
	useSourceViewer.getState().show(assetId);
}

export function closeSourceViewer(): void {
	useSourceViewer.getState().show(null);
}

/**
 * Puts part of a file on the timeline, at the playhead or at `time`:
 * "insert" pushes later clips on all tracks, "overwrite" replaces what is there,
 * "append" adds it after the last clip.
 */
export function placeSource({
	editor,
	assetId,
	from,
	to,
	mode,
	time,
}: { editor: EditorCore; mode: PlaceMode; time?: MediaTime } & SourcePart): ElementRef {
	const asset = requireFile({ editor, assetId });
	const { tracks, bookmarks } = editor.scenes.getActiveScene();
	const settings = settingsForFirstClip({ editor, asset });
	const fps = settings?.fps ?? editor.project.getActive().settings.fps;
	const startTime = whereToPlace({ editor, time });
	const clip = buildSourceClip({ asset, from, to, startTime, fps });
	const { tracks: changed, placed, ref } = placeClip({ tracks, clip, mode });
	const after = {
		tracks: changed,
		bookmarks: mode === "insert" ? pushBookmarks({ bookmarks, at: placed.startTime, length: placed.duration }) : bookmarks,
	};
	const commands: Command[] = [new ChangeTimelineCommand({ before: { tracks, bookmarks }, after, selected: [ref] })];
	if (settings) commands.push(new UpdateProjectSettingsCommand(settings));
	editor.playback.pause();
	editor.command.execute({ command: new BatchCommand(commands), ripple: false });
	// Ready for the next one, so several parts can be added in a row.
	if (mode !== "append") editor.playback.seek({ time: roundMediaTime({ time: placed.startTime + placed.duration }) });
	return ref;
}

/** Puts a part where it was dropped on the timeline. */
export function dropSource({ editor, assetId, from, to, place }: { editor: EditorCore; place: MediaDropPlace } & SourcePart): void {
	const asset = requireFile({ editor, assetId });
	const { fps } = editor.project.getActive().settings;
	const { startTime, trackId, trackIndex } = place;
	const element = buildSourceClip({ asset, from, to, startTime, fps });
	if (trackId === null) {
		const addTrack = new AddTrackCommand({ type: element.type === "audio" ? "audio" : "video", index: trackIndex });
		const insert = new InsertElementCommand({ element, placement: { mode: "explicit", trackId: addTrack.getTrackId() } });
		editor.command.execute({ command: new BatchCommand([addTrack, insert]) });
		return;
	}
	const isFree = isTrackFree({ tracks: editor.scenes.getActiveScene().tracks, trackId, element });
	editor.timeline.insertElement({ element, placement: isFree ? { mode: "explicit", trackId } : { mode: "auto" } });
}

function requireFile({ editor, assetId }: { editor: EditorCore; assetId: string }): MediaAsset {
	const asset = editor.media.getAssets().find(({ id }) => id === assetId);
	if (!asset) throw new Error("That file isn't in the media library any more.");
	if (asset.nested) throw new Error("A compound clip can't be opened here. Double-click it on the timeline instead.");
	return asset;
}

function whereToPlace({ editor, time }: { editor: EditorCore; time?: MediaTime }): MediaTime {
	const { fps } = editor.project.getActive().settings;
	const wanted = roundFrameTime({ time: time ?? editor.playback.getCurrentTime(), fps });
	// The playhead goes no further than the last frame. From there people mean the end.
	return wanted >= editor.timeline.getLastFrameTime() ? editor.timeline.getTotalDuration() : wanted;
}

/** The first picture on an empty timeline decides the canvas and the frame rate, as with every other way to add it. */
function settingsForFirstClip({ editor, asset }: { editor: EditorCore; asset: MediaAsset }): Partial<TProjectSettings> | null {
	const { overlay, main, audio } = editor.scenes.getActiveScene().tracks;
	const isEmpty = [...overlay, main, ...audio].every(({ elements }) => elements.length === 0);
	if (!isEmpty || asset.type === "audio") return null;
	const { settings } = editor.project.getActive();
	const { width, height, fps, type } = asset;
	const canvasSize = settings.canvasSizeMode !== "custom" && width && height ? { width, height } : null;
	const updates: Partial<TProjectSettings> = {
		...(canvasSize && { canvasSize }),
		...(canvasSize && !settings.originalCanvasSize && { originalCanvasSize: canvasSize }),
		...(type === "video" && fps && !settings.fpsLocked && { fps: floatToFrameRate(fps) }),
	};
	return Object.keys(updates).length > 0 ? updates : null;
}
