// Finds where a clip's shots change and cuts it there, as one undo step.

import type { EditorCore } from "@/core";
import { BatchCommand } from "@/commands";
import { SplitElementsCommand } from "@/commands/timeline/element/split-elements";
import { footageLength, getSourceSpanAtClipTime, getTimelineDurationForSourceSpan } from "@/retime";
import type { VideoElement } from "@/timeline";
import { roundFrameTime, roundMediaTime, TICKS_PER_SECOND } from "@/wasm";
import { findScenes } from "./find-scenes";

export async function splitAtScenes({
	editor,
	trackId,
	elementId,
	sensitivity,
	onProgress,
	signal,
}: {
	editor: EditorCore;
	trackId: string;
	elementId: string;
	/** 0 finds only hard cuts, 1 also softer changes. */
	sensitivity?: number;
	onProgress?: (share: number) => void;
	signal?: AbortSignal;
}): Promise<{ cuts: number }> {
	const read = () => {
		const { main, overlay } = editor.scenes.getActiveScene().tracks;
		const track = [main, ...overlay].find(({ id }) => id === trackId);
		return track?.elements.find((element): element is VideoElement => element.id === elementId && element.type === "video");
	};
	const clip = read();
	const asset = clip && editor.media.getAssets().find(({ id }) => id === clip.mediaId);
	if (asset?.nested) throw new Error("Open the compound clip and split the clips inside it.");
	const file = asset?.file;
	if (!clip || !file) throw new Error("Only video clips have scenes to find.");

	const span = getSourceSpanAtClipTime({ clipTime: clip.duration, retime: clip.retime });
	// A backwards clip counts its footage from the end of the file.
	const total = clip.retime?.reverse ? footageLength(clip) : null;
	const from = (total === null ? clip.trimStart : total - clip.trimStart - span) / TICKS_PER_SECOND;
	const found = await findScenes({ file, start: from, end: from + span / TICKS_PER_SECOND, sensitivity, onProgress, signal });
	const scenes = total === null ? found : found.map((scene) => total / TICKS_PER_SECOND - scene);
	const now = read();
	if (!now || now.startTime !== clip.startTime || now.duration !== clip.duration || now.trimStart !== clip.trimStart) {
		throw new Error("The clip changed while looking for scenes. Try again.");
	}

	const rate = editor.project.getActive().settings.fps;
	const frame = (TICKS_PER_SECOND * rate.denominator) / rate.numerator;
	const times = scenes
		.map((scene) =>
			roundFrameTime({
				time: roundMediaTime({
					time:
						clip.startTime +
						getTimelineDurationForSourceSpan({ sourceSpan: scene * TICKS_PER_SECOND - clip.trimStart, retime: clip.retime }),
				}),
				fps: rate,
			}),
		)
		.filter((time) => time >= clip.startTime + frame && time <= clip.startTime + clip.duration - frame);
	const unique = [...new Set(times)].sort((a, b) => b - a);
	if (unique.length === 0) return { cuts: 0 };
	// From the end backwards: the part before each cut keeps the clip's id.
	editor.command.execute({
		command: new BatchCommand(unique.map((splitTime) => new SplitElementsCommand({ elements: [{ trackId, elementId }], splitTime }))),
	});
	return { cuts: unique.length };
}
