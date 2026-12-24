// Combining clips, as the panel, the menus and the AI agent do it. Each call is
// one step to undo, and throws an error that says what to do instead.

import { ReplaceScenesCommand } from "@/commands/scene/replace-scenes";
import { TracksSnapshotCommand } from "@/commands/timeline/tracks-snapshot";
import type { EditorCore } from "@/core";
import { frameRateToFloat } from "@/fps/utils";
import type { ElementRef } from "@/timeline";
import { type ClipUpdate, placedClips } from "./clips";
import { hasPicture } from "./matte";
import { SHUTTER, withShutterAngle } from "./motion-blur";
import { planController } from "./plan-controller";
import { type MatteChoice, planMatte, planVideoInsideText, shownInside } from "./plan-matte";
import { movedBy, planParent, type Stage } from "./plan-parent";
import { compositingOf } from "./types";

interface InEditor {
	editor: EditorCore;
}

const tracksOf = (editor: EditorCore) => editor.scenes.getActiveScene().tracks;

function stageOf(editor: EditorCore): Stage {
	const { canvasSize, fps } = editor.project.getActive().settings;
	return { tracks: tracksOf(editor), canvas: canvasSize, mediaAssets: editor.media.getAssets(), fps: frameRateToFloat(fps) };
}

const save = ({ editor, updates }: InEditor & { updates: ClipUpdate[] }) => editor.timeline.updateElements({ updates });

/** Shows a clip only inside another one, or by itself again without a choice. */
export function setMatte({ editor, clipId, choice }: InEditor & { clipId: string; choice: MatteChoice | null }): void {
	save({ editor, updates: planMatte({ tracks: tracksOf(editor), clipId, choice }) });
}

/** Shows the videos and pictures of a selection inside the title (or the shape) in it. Returns how many. */
export function putVideoInsideText({ editor, clips }: InEditor & { clips: readonly ElementRef[] }): number {
	const updates = planVideoInsideText({ tracks: tracksOf(editor), clips });
	save({ editor, updates });
	return updates.filter(({ patch }) => patch.matte).length;
}

/** Shows a clip by itself again that others were shown in. */
export function releaseStencil({ editor, clipId }: InEditor & { clipId: string }): void {
	const updates = shownInside({ tracks: tracksOf(editor), clipId }).map(({ trackId, element }) => ({ trackId, elementId: element.id, patch: { matte: undefined } }));
	if (updates.length > 0) save({ editor, updates });
}

/**
 * Makes clips move, grow and turn with another one, or lets them go when
 * `parentId` is null. Either way they stay where they are at `time`.
 */
export function setParent({
	editor,
	clipIds,
	parentId,
	time = editor.playback.getCurrentTime(),
}: InEditor & { clipIds: readonly string[]; parentId: string | null; time?: number }): void {
	const updates = planParent({ ...stageOf(editor), clipIds, parentId, time });
	if (updates.length > 0) save({ editor, updates });
}

/** Lets go of every clip that moves with a clip. */
export function releaseChildren({ editor, clipId }: InEditor & { clipId: string }): void {
	setParent({ editor, clipIds: movedBy({ tracks: tracksOf(editor), clipId }).map(({ element }) => element.id), parentId: null });
}

/** Adds an invisible layer in the middle of the clips, which then move with it. Selects it and returns where it is. */
export function addController({ editor, clipIds, time = editor.playback.getCurrentTime() }: InEditor & { clipIds: readonly string[]; time?: number }): ElementRef {
	const stage = stageOf(editor);
	const { tracks, controller } = planController({ ...stage, clipIds, time });
	editor.command.execute({ command: new TracksSnapshotCommand({ before: stage.tracks, after: tracks }) });
	editor.selection.setSelectedElements({ elements: [controller] });
	return controller;
}

/** Turns motion blur on or off for clips. Returns how many it counts for. */
export function setMotionBlur({ editor, clipIds, isOn }: InEditor & { clipIds: readonly string[]; isOn: boolean }): number {
	const clips = placedClips(tracksOf(editor)).filter(({ element }) => clipIds.includes(element.id) && hasPicture(element));
	if (clips.length === 0) throw new Error("Pick a video, picture, title or shape first.");
	save({ editor, updates: clips.map(({ trackId, element }) => ({ trackId, elementId: element.id, patch: { motionBlur: isOn || undefined } })) });
	return clips.length;
}

/** Motion blur for the selection: on for all, or off when all of it had it. */
export function toggleMotionBlur({ editor, clips }: InEditor & { clips: readonly ElementRef[] }): void {
	const clipIds = clips.map(({ elementId }) => elementId);
	const chosen = placedClips(tracksOf(editor)).filter(({ element }) => clipIds.includes(element.id) && hasPicture(element));
	setMotionBlur({ editor, clipIds, isOn: chosen.some(({ element }) => !compositingOf(element).motionBlur) });
}

/** How long the shutter stays open in the whole project, in degrees: 180 looks like film, more smears more. */
export function setShutterAngle({ editor, angle }: InEditor & { angle: number }): void {
	if (!(angle >= SHUTTER.min && angle <= SHUTTER.max)) throw new Error(`Pick an amount of blur from ${SHUTTER.min} to ${SHUTTER.max} degrees. Film uses ${SHUTTER.standard}.`);
	const before = editor.scenes.getScenes();
	const after = withShutterAngle({ scenes: before, angle });
	if (after.every((scene, index) => scene === before[index])) return;
	editor.command.execute({ command: new ReplaceScenesCommand({ before, after, selected: editor.selection.getSelectedElements() }), ripple: false });
}
