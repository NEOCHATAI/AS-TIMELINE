// Applies text presets to the timeline, each call as one undo step.

import type { EditorCore } from "@/core";
import { updateClipParams, type ClipRef } from "@/motion/clip-params";
import type { MotionPhase } from "@/motion/types";
import type { ParamValues } from "@/params";
import { DEFAULTS } from "@/timeline/defaults";
import { buildTextElement } from "@/timeline/element-utils";
import { TEXT_EDGE_PRESETS, TEXT_LOOP_PRESETS } from "./animation/presets";
import { applyTextLook, getTextLook } from "./looks";

const PHASE_KEY = { in: "animateIn", out: "animateOut", loop: "animateLoop" } as const satisfies Record<MotionPhase, string>;

export interface TextAnimationChoice {
	phase: MotionPhase;
	/** "none" removes it. */
	preset: string;
	/** Seconds, for in and out; 0 is the preset's own. */
	duration?: number;
	/** Percent. */
	stagger?: number;
	/** Percent. */
	intensity?: number;
	unit?: "auto" | "char" | "word" | "line" | "all";
	order?: "auto" | "forward" | "backward" | "center" | "edges" | "random";
}

const within = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The settings for one animation choice. Throws for an unknown preset. */
export function textAnimationSettings({ phase, preset, duration, stagger, intensity, unit, order }: TextAnimationChoice): ParamValues {
	const known = phase === "loop" ? TEXT_LOOP_PRESETS : TEXT_EDGE_PRESETS;
	if (preset !== "none" && !known.some(({ id }) => id === preset)) throw new Error(`There is no text animation "${preset}" for ${phase}.`);
	const key = PHASE_KEY[phase];
	return {
		[key]: preset,
		...(phase !== "loop" && duration !== undefined ? { [`${key}.duration`]: within(duration, 0, 20) } : {}),
		...(stagger !== undefined ? { [`${key}.stagger`]: within(stagger, 0, 400) } : {}),
		...(intensity !== undefined ? { [`${key}.intensity`]: within(intensity, 0, 300) } : {}),
		...(unit ? { [`${key}.unit`]: unit } : {}),
		...(order && phase !== "loop" ? { [`${key}.order`]: order } : {}),
	};
}

export function setTextAnimation({ editor, targets, ...choice }: { editor: EditorCore; targets: readonly ClipRef[] } & TextAnimationChoice): number {
	const settings = textAnimationSettings(choice);
	return updateClipParams({ editor, targets, accepts: ({ type }) => type === "text", change: () => settings });
}

export function setTextLook({ editor, targets, lookId }: { editor: EditorCore; targets: readonly ClipRef[]; lookId: string }): number {
	const look = getTextLook(lookId);
	if (!look) throw new Error(`There is no text style called "${lookId}".`);
	const canvasHeight = editor.project.getActive().settings.canvasSize.height;
	return updateClipParams({
		editor,
		targets,
		accepts: ({ type }) => type === "text",
		change: ({ params }) => ({ ...applyTextLook({ params, look, canvasHeight }), "text.look": look.id }),
	});
}

/** Adds a text at the playhead with the given settings. */
export function addText({ editor, params = {}, lookId }: { editor: EditorCore; params?: ParamValues; lookId?: string }): void {
	const canvasHeight = editor.project.getActive().settings.canvasSize.height;
	const element = buildTextElement({ raw: { ...DEFAULTS.text.element, params }, startTime: editor.playback.getCurrentTime() });
	const look = lookId ? getTextLook(lookId) : undefined;
	editor.timeline.insertElement({
		element: look ? { ...element, params: { ...applyTextLook({ params: element.params, look, canvasHeight }), "text.look": look.id } } : element,
		placement: { mode: "auto" },
	});
}
