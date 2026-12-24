// Applies presets to clips on the timeline, each call as one undo step.

import type { EditorCore } from "@/core";
import type { ParamValues } from "@/params";
import type { TimelineElement } from "@/timeline";
import { EDGE_MOTIONS, LOOP_MOTIONS } from "./presets";
import type { MotionPhase } from "./types";

export interface ClipRef {
	trackId: string;
	elementId: string;
}

const VISUAL: ReadonlySet<TimelineElement["type"]> = new Set(["video", "image", "text", "sticker", "graphic"]);

/** Changes the settings of clips `accepts` says yes to. Returns how many that were. */
export function updateClipParams({
	editor,
	targets,
	accepts = ({ type }) => VISUAL.has(type),
	change,
}: {
	editor: EditorCore;
	targets: readonly ClipRef[];
	accepts?: (element: TimelineElement) => boolean;
	change: (args: { element: TimelineElement; params: ParamValues }) => ParamValues;
}): number {
	const updates = editor.timeline
		.getElementsWithTracks({ elements: [...targets] })
		.filter(({ element }) => accepts(element))
		.map(({ track, element }) => ({
			trackId: track.id,
			elementId: element.id,
			patch: { params: { ...element.params, ...change({ element, params: element.params }) } } as Partial<TimelineElement>,
		}));
	if (updates.length > 0) editor.timeline.updateElements({ updates });
	return updates.length;
}

export interface PhaseChoice {
	phase: MotionPhase;
	/** "none" removes it. */
	preset: string;
	/** Seconds, for in and out; 0 is the preset's own. */
	duration?: number;
	/** Percent. */
	intensity?: number;
	/** Percent, for loops. */
	speed?: number;
}

/** Adds an entrance, exit or loop to whole clips. Throws for an unknown preset. */
export function setClipMotion({ editor, targets, phase, preset, duration, intensity, speed }: { editor: EditorCore; targets: readonly ClipRef[] } & PhaseChoice): number {
	const known = phase === "loop" ? LOOP_MOTIONS : EDGE_MOTIONS;
	if (preset !== "none" && !known.some(({ id }) => id === preset)) throw new Error(`There is no ${phase} motion called "${preset}".`);
	return updateClipParams({
		editor,
		targets,
		change: () => ({
			[`motion.${phase}`]: preset,
			...(phase !== "loop" && duration !== undefined ? { [`motion.${phase}.duration`]: Math.min(10, Math.max(0, duration)) } : {}),
			...(intensity !== undefined ? { [`motion.${phase}.intensity`]: Math.min(300, Math.max(0, intensity)) } : {}),
			...(phase === "loop" && speed !== undefined ? { "motion.loop.speed": Math.min(500, Math.max(5, speed)) } : {}),
		}),
	});
}
