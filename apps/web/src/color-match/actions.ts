// Making clips look like another clip or picture, as the Color workspace and the
// AI agent use it.

import type { EditorCore } from "@/core";
import { currentClip } from "@/follow/actions";
import { type FilmedClip, filmedTargets, isFilmed } from "@/grading/actions";
import { colorMapOf, toolsAround } from "@/grading/chain";
import { withSettings } from "@/grading/grade-effects";
import { fileOf, momentsOf, readPicture, readVideoFrames, type Running } from "@/grading/read-frames";
import { type Colors, collectColors } from "@/grading/samples";
import { getFileTimeAtClipTime } from "@/retime";
import type { ElementRef } from "@/timeline";
import { TICKS_PER_SECOND } from "@/wasm";
import { atStrength, matchColors, type MatchedGrade } from "./match";

/** What to look like. */
export type MatchReference =
	/** A clip on this timeline as it is graded now: all of it, or the one frame shown at `time` on the timeline. */
	| { kind: "clip"; clipId: string; time?: number }
	/** A picture or video from the media library as it is: all of it, or the frame at `seconds`. */
	| { kind: "media"; mediaId: string; seconds?: number }
	/** A picture file that isn't in the project. */
	| { kind: "picture"; file: Blob };

export interface PreparedMatch {
	clipId: string;
	/** The match at full strength. */
	grade: MatchedGrade;
}

const FRAMES = 7;

async function referenceColors({ editor, reference, ...running }: { editor: EditorCore; reference: MatchReference } & Running): Promise<Colors> {
	if (reference.kind === "picture") return collectColors({ frames: [await readPicture({ file: reference.file })] });
	if (reference.kind === "media") {
		const { file, type, duration } = fileOf({ editor, mediaId: reference.mediaId });
		if (type === "image") return collectColors({ frames: [await readPicture({ file })] });
		const seconds = reference.seconds === undefined ? Array.from({ length: FRAMES }, (_, i) => ((duration ?? 0) * (i + 0.5)) / FRAMES) : [reference.seconds];
		return collectColors({ frames: await readVideoFrames({ file, seconds, ...running }) });
	}
	const { clip } = currentClip({ editor, clipId: reference.clipId });
	if (!isFilmed(clip)) throw new Error("Pick a video or a picture to match to.");
	const { file } = fileOf({ editor, mediaId: clip.mediaId });
	const localTime = reference.time === undefined ? clip.duration / 2 : Math.min(clip.duration, Math.max(0, reference.time - clip.startTime));
	const map = colorMapOf(toolsAround({ element: clip, types: [], localTime })[0]);
	if (clip.type === "image") return collectColors({ frames: [await readPicture({ file })], map });
	const seconds = reference.time === undefined ? momentsOf({ clip, count: FRAMES }) : [Math.max(0, getFileTimeAtClipTime({ footage: clip, clipTime: localTime }) / TICKS_PER_SECOND)];
	return collectColors({ frames: await readVideoFrames({ file, seconds, ...running }), map });
}

/** Works out the match for each clip and changes nothing yet. A clip that is its own reference is left out. */
export async function prepareMatch({
	editor,
	clips,
	reference,
	signal,
	onProgress,
}: { editor: EditorCore; clips?: readonly ElementRef[]; reference: MatchReference } & Running): Promise<PreparedMatch[]> {
	const targets = filmedTargets({ editor, clips }).filter(({ id }) => reference.kind !== "clip" || reference.clipId !== id);
	if (targets.length === 0) throw new Error("A clip can't be matched to itself. Pick another one.");
	const steps = targets.length + 1;
	const aim = await referenceColors({ editor, reference, signal, onProgress: (share) => onProgress?.(share / steps) });
	const prepared: PreparedMatch[] = [];
	for (const [i, clip] of targets.entries()) {
		const { file } = fileOf({ editor, mediaId: clip.mediaId });
		const frames =
			clip.type === "image"
				? [await readPicture({ file })]
				: await readVideoFrames({ file, seconds: momentsOf({ clip, count: FRAMES }), signal, onProgress: (share) => onProgress?.((i + 1 + share * 0.8) / steps) });
		signal?.throwIfAborted();
		const [before, between, after] = toolsAround({ element: clip, types: ["grade-basic", "color-wheels"], localTime: clip.duration / 2 }).map(colorMapOf);
		// The solver takes up to a second, so the progress gets drawn first.
		await new Promise((resolve) => setTimeout(resolve));
		signal?.throwIfAborted();
		prepared.push({ clipId: clip.id, grade: matchColors({ colors: collectColors({ frames, map: before }), reference: aim, between, after }) });
		onProgress?.((i + 2) / steps);
	}
	return prepared;
}

function matchPatches({ editor, prepared, strength }: { editor: EditorCore; prepared: readonly PreparedMatch[]; strength: number }) {
	return prepared.map(({ clipId, grade }) => {
		const { trackId, clip } = currentClip({ editor, clipId });
		const { basic, wheels } = atStrength({ grade, strength });
		const graded = withSettings({ element: clip as FilmedClip, type: "grade-basic", settings: { ...basic } });
		const hasWheels = graded.effects?.some(({ type }) => type === "color-wheels");
		const isLeaning = [wheels.shAmt, wheels.mdAmt, wheels.hiAmt, wheels.shLvl, wheels.mdLvl, wheels.hiLvl].some((value) => value !== 0);
		// The wheels are only added to the clip when they do something.
		const patch = hasWheels || isLeaning ? withSettings({ element: graded, type: "color-wheels", settings: { ...wheels, mix: 100 } }) : graded;
		return { trackId, elementId: clipId, patch };
	});
}

/** Writes a prepared match into the clips' colour settings, at 0 to 100 percent. One undo step. */
export function applyMatch(options: { editor: EditorCore; prepared: readonly PreparedMatch[]; strength: number }): void {
	options.editor.timeline.updateElements({ updates: matchPatches(options) });
}

/** The same while the strength is dragged. `editor.timeline.commitPreview()` keeps it. */
export function previewMatch(options: { editor: EditorCore; prepared: readonly PreparedMatch[]; strength: number }): void {
	options.editor.timeline.previewElements({ updates: matchPatches(options).map(({ patch, ...ref }) => ({ ...ref, updates: patch })) });
}

/** Makes the clips (the selected ones if none are named) look like the reference. One undo step for all of them. */
export async function matchColor({
	editor,
	clips,
	reference,
	strength = 100,
	signal,
	onProgress,
}: { editor: EditorCore; clips?: readonly ElementRef[]; reference: MatchReference; strength?: number } & Running): Promise<PreparedMatch[]> {
	const prepared = await prepareMatch({ editor, clips, reference, signal, onProgress });
	applyMatch({ editor, prepared, strength: Math.min(100, Math.max(0, strength)) });
	return prepared;
}
