// Automatic grading, as the Color workspace and the AI agent use it.

import type { EditorCore } from "@/core";
import { canvasSize, currentClip } from "@/follow/actions";
import { placeFootage, type Point } from "@/follow/place";
import { getFileTimeAtClipTime } from "@/retime";
import type { ElementRef, ImageElement, TimelineElement, VideoElement } from "@/timeline";
import { clipsAt } from "@/timeline/edit-targets";
import { TICKS_PER_SECOND } from "@/wasm";
import { type AutoValues, solveAutoColor } from "./auto-color";
import { colorMapOf, toolsAround } from "./chain";
import { carryGrade, type GradableElement, isGradable, isGradeTool, settingsAt, withSettings } from "./grade-effects";
import { fileOf, readClipFrames, readPicture, readVideoFrames, type Running } from "./read-frames";
import { collectColors } from "./samples";
import { balanceFromSpot } from "./white-balance";

export type FilmedClip = VideoElement | ImageElement;
export const isFilmed = (element: TimelineElement | undefined): element is FilmedClip => element?.type === "video" || element?.type === "image";

/** The clips named, or the selected ones, or else the picture under the playhead. */
export function gradeTargets({ editor, clips }: { editor: EditorCore; clips?: readonly ElementRef[] }): ElementRef[] {
	const canGrade = (refs: readonly ElementRef[]) => editor.timeline.getElementsWithTracks({ elements: [...refs] }).filter(({ element }) => isGradable(element)).map(({ track, element }) => ({ trackId: track.id, elementId: element.id }));
	if (clips) return canGrade(clips);
	const selected = canGrade(editor.selection.getSelectedElements());
	if (selected.length > 0) return selected;
	const { tracks } = editor.scenes.getActiveScene();
	return canGrade(clipsAt({ tracks, time: editor.playback.getCurrentTime() + 1 })).slice(0, 1);
}

export function filmedTargets(args: { editor: EditorCore; clips?: readonly ElementRef[] }): FilmedClip[] {
	const refs = gradeTargets(args);
	if (refs.length === 0) throw new Error("Select a clip first.");
	const found = args.editor.timeline.getElementsWithTracks({ elements: refs }).map(({ element }) => element).filter(isFilmed);
	if (found.length === 0) throw new Error("This works on videos and pictures. Select one of those.");
	return found;
}

export interface AutoColorResult {
	clipId: string;
	values: AutoValues;
	/** False when the clip was fine as it was. */
	isChanged: boolean;
}

/** Sets white balance, light and contrast of each clip from its own picture. One undo step for all of them. */
export async function autoColor({ editor, clips, signal, onProgress }: { editor: EditorCore; clips?: readonly ElementRef[] } & Running): Promise<AutoColorResult[]> {
	const targets = filmedTargets({ editor, clips });
	const results: AutoColorResult[] = [];
	for (const [i, clip] of targets.entries()) {
		const frames = await readClipFrames({ editor, clip, signal, onProgress: (share) => onProgress?.((i + share) / targets.length) });
		signal?.throwIfAborted();
		const [before, after] = toolsAround({ element: clip, types: ["grade-basic"], localTime: clip.duration / 2 }).map(colorMapOf);
		const values = solveAutoColor({ colors: collectColors({ frames, map: before }), after });
		const now = settingsAt({ element: clip, type: "grade-basic", localTime: 0 });
		const isChanged = Object.entries(values).some(([key, value]) => now[key] !== value);
		results.push({ clipId: clip.id, values, isChanged });
		onProgress?.((i + 1) / targets.length);
	}
	const updates = results.filter(({ isChanged }) => isChanged).map(({ clipId, values }) => {
		const { trackId, clip } = currentClip({ editor, clipId });
		return { trackId, elementId: clipId, patch: withSettings({ element: clip as FilmedClip, type: "grade-basic", settings: { ...values } }) };
	});
	editor.timeline.updateElements({ updates });
	return results;
}

/** Large enough that a small grey thing is more than one pixel. */
const PICK_SIDE = 960;

/** Sets temperature and tint so that what is at this spot of the canvas turns grey. The other settings stay. */
export async function pickWhiteBalance({
	editor,
	clip,
	at,
	time = editor.playback.getCurrentTime(),
}: {
	editor: EditorCore;
	clip: FilmedClip;
	/** Canvas pixels from its middle. */
	at: Point;
	/** The moment on the timeline that was clicked. */
	time?: number;
}): Promise<{ temperature: number; tint: number }> {
	const { file, width, height } = fileOf({ editor, mediaId: clip.mediaId });
	const localTime = Math.min(clip.duration, Math.max(0, time - clip.startTime));
	const isVideo = clip.type === "video";
	const fileSeconds = isVideo ? Math.max(0, getFileTimeAtClipTime({ footage: clip, clipTime: localTime }) / TICKS_PER_SECOND) : 0;
	const frame = isVideo ? (await readVideoFrames({ file, seconds: [fileSeconds], maxSide: PICK_SIDE }))[0] : await readPicture({ file, maxSide: PICK_SIDE });
	const picture = width && height ? { width, height } : frame;
	const { toFootage } = placeFootage({ clip: { ...clip, type: "video" }, picture, canvas: canvasSize(editor), localTime, fileSeconds });
	const [before] = toolsAround({ element: clip, types: ["grade-basic"], localTime });
	const balance = balanceFromSpot({ frame, at: toFootage(at), map: colorMapOf(before) });
	const now = currentClip({ editor, clipId: clip.id });
	editor.timeline.updateElements({
		updates: [{ trackId: now.trackId, elementId: clip.id, patch: withSettings({ element: now.clip as FilmedClip, type: "grade-basic", settings: balance }) }],
	});
	return balance;
}

/** Gives clips the grade of one clip, keyframes included. Their other effects stay. Returns how many changed; one undo step. */
export function copyGradeTo({ editor, from, to }: { editor: EditorCore; from: ElementRef; to: readonly ElementRef[] }): number {
	const source = gradedClip({ editor, from });
	const targets = editor.timeline.getElementsWithTracks({ elements: to.filter(({ elementId }) => elementId !== from.elementId) }).filter(({ element }) => isGradable(element));
	if (targets.length === 0) throw new Error("Select the clips that should get this grade too.");
	editor.timeline.updateElements({
		updates: targets.map(({ track, element }) => ({ trackId: track.id, elementId: element.id, patch: carryGrade({ from: source, to: element as GradableElement }) })),
	});
	return targets.length;
}

/** The same grade on every clip of this timeline that shows the same file. */
export function gradeSameSource({ editor, from }: { editor: EditorCore; from: ElementRef }): number {
	const source = gradedClip({ editor, from });
	if (!isFilmed(source)) throw new Error("This works on videos and pictures. Select one of those.");
	const to = sameSource({ editor, clip: source });
	if (to.length === 0) throw new Error("No other clip on this timeline uses the same file.");
	return copyGradeTo({ editor, from, to });
}

/** The other clips of this timeline that show the same file. */
export function sameSource({ editor, clip }: { editor: EditorCore; clip: FilmedClip }): ElementRef[] {
	const { overlay, main } = editor.scenes.getActiveScene().tracks;
	return [...overlay, main].flatMap((track) =>
		track.elements.filter((element) => isFilmed(element) && element.mediaId === clip.mediaId && element.id !== clip.id).map(({ id }) => ({ trackId: track.id, elementId: id })),
	);
}

function gradedClip({ editor, from }: { editor: EditorCore; from: ElementRef }): GradableElement {
	const element = editor.timeline.getElementsWithTracks({ elements: [from] })[0]?.element;
	if (!isGradable(element)) throw new Error("Select a clip first.");
	if (!element.effects?.some(isGradeTool)) throw new Error("This clip has no grade to copy yet.");
	return element;
}
