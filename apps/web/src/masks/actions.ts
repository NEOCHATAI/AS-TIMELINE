// What can be done with a clip's masks, as the panel and the AI agent use it.
// Each is one step to undo.

import type { EditorCore } from "@/core";
import { currentClip } from "@/follow/actions";
import { type FollowedTarget, useFollowStore } from "@/follow/follow-store";
import { buildDefaultMaskInstance, getMaskDefinition, masksRegistry } from "@/masks";
import type { ParamDefinition } from "@/params";
import type { MaskableElement } from "@/timeline";
import { isMaskableElement } from "@/timeline/element-utils";
import { clamp } from "@/utils/math";
import { type FilmedMoment, filmedMoment, maskAt, pathForTarget, targetPose } from "./follow-path";
import { withParams } from "./resolve";
import type { Mask, MaskMode, MaskType } from "./types";

interface ClipArgs {
	editor: EditorCore;
	clipId: string;
	/** Where on the timeline the settings count, for masks that move. Missing: the playhead. */
	time?: number;
}

interface MaskArgs extends ClipArgs {
	maskId: string;
}

export interface MaskChange {
	/**
	 * Its own settings. Places and sizes are shares of the clip, counted from its
	 * middle; feather and expansion are pixels of the canvas; opacity is 0..1.
	 */
	params?: Readonly<Record<string, number | string | boolean>>;
	mode?: MaskMode;
	/** What it keeps effects inside of: all of them, or these. Null makes it cut the clip. */
	limits?: "all" | string[] | null;
	/** For a mask that moves with a target. */
	withSize?: boolean;
	withTurn?: boolean;
}

const MODES: readonly MaskMode[] = ["add", "subtract", "intersect"];

function clipWithMasks({ editor, clipId, time }: ClipArgs): { trackId: string; clip: MaskableElement; masks: readonly Mask[]; moment: FilmedMoment | null } {
	const { trackId, clip } = currentClip({ editor, clipId });
	if (!isMaskableElement(clip)) throw new Error("Only videos, pictures and shapes can have masks.");
	const moment = filmedMoment({ element: clip, mediaAssets: editor.media.getAssets(), time: time ?? editor.playback.getCurrentTime() });
	return { trackId, clip, masks: clip.masks ?? [], moment };
}

function saveMasks({ editor, trackId, clipId, masks }: { editor: EditorCore; trackId: string; clipId: string; masks: Mask[] }): void {
	editor.timeline.updateElements({ updates: [{ trackId, elementId: clipId, patch: { masks } as Partial<MaskableElement> }] });
}

/** Changes one mask, handed over as it lies at the moment. */
function editMask({ maskId, change, ...args }: MaskArgs & { change: (given: { mask: Mask; clip: MaskableElement; moment: FilmedMoment | null }) => Mask }): void {
	const { trackId, clip, masks, moment } = clipWithMasks(args);
	if (!masks.some(({ id }) => id === maskId)) throw new Error("That mask isn't on this clip any more.");
	const edited = masks.map((mask) => (mask.id === maskId ? change({ mask: maskAt({ mask, moment }), clip, moment }) : mask));
	saveMasks({ editor: args.editor, trackId, clipId: args.clipId, masks: edited });
}

function checkedParam({ definition, value }: { definition: ParamDefinition<string>; value: number | string | boolean }): number | string | boolean {
	const name = definition.label.toLowerCase();
	if (definition.type === "number") {
		if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`The mask's ${name} has to be a number.`);
		const shown = definition.displayMultiplier ?? 1;
		return clamp({ value, min: definition.min / shown, max: (definition.max ?? Number.POSITIVE_INFINITY) / shown });
	}
	if (definition.type === "select" && !definition.options.some((option) => option.value === value)) {
		throw new Error(`The mask's ${name} can be ${definition.options.map((option) => option.value).join(", ")}.`);
	}
	return value;
}

/** Settings of text masks that the panel shows without a definition. */
const PLAIN_SETTINGS: Record<string, "string" | "number" | "boolean"> = {
	inverted: "boolean",
	content: "string",
	fontFamily: "string",
	letterSpacing: "number",
	lineHeight: "number",
};

function withChange<TMask extends Mask>({ mask, clip, change }: { mask: TMask; clip: MaskableElement; change: MaskChange }): TMask {
	const { params = {}, mode, limits, withSize, withTurn } = change;
	const definition = getMaskDefinition(mask.type);
	const checked: Record<string, number | string | boolean> = {};
	for (const [key, value] of Object.entries(params)) {
		const known = definition.params.find((param) => param.key === key);
		if (known) checked[key] = checkedParam({ definition: known, value });
		else if (PLAIN_SETTINGS[key] === typeof value && (key === "inverted" || mask.type === "text")) checked[key] = value;
		else throw new Error(`This mask has no setting "${key}". It has ${["inverted", ...definition.params.map((param) => param.key)].join(", ")}.`);
	}
	if (mode && !MODES.includes(mode)) throw new Error(`A mask can join the others by ${MODES.join(", ")}.`);
	if (Array.isArray(limits)) {
		const missing = limits.find((id) => !clip.effects?.some((effect) => effect.id === id));
		if (limits.length === 0 || missing !== undefined) throw new Error("Pick an effect that is on this clip, or all of them.");
	}
	return {
		...withParams(mask, checked),
		mode: mode ?? mask.mode,
		limits: limits === undefined ? mask.limits : (limits ?? undefined),
		path: mask.path && { ...mask.path, withSize: withSize ?? mask.path.withSize, withTurn: withTurn ?? mask.path.withTurn },
	};
}

/** Puts one more mask on a clip and returns its id. */
export function addMask({ type, change = {}, elementSize, ...args }: ClipArgs & { type: MaskType; change?: MaskChange; elementSize?: { width: number; height: number } }): string {
	if (!masksRegistry.has(type)) throw new Error(`There is no "${type}" mask.`);
	const { trackId, clip, masks } = clipWithMasks(args);
	const mask = withChange({ mask: buildDefaultMaskInstance({ maskType: type, elementSize }), clip, change });
	saveMasks({ editor: args.editor, trackId, clipId: args.clipId, masks: [...masks, mask] });
	return mask.id;
}

export function changeMask({ change, ...args }: MaskArgs & { change: MaskChange }): void {
	editMask({ ...args, change: ({ mask, clip }) => withChange({ mask, clip, change }) });
}

function targetFor({ clip }: { clip: MaskableElement }): FollowedTarget {
	const target = useFollowStore.getState().targets[clip.id];
	if (clip.type !== "video") throw new Error("Only things in a video can be followed.");
	if (!target || target.mediaId !== clip.mediaId) throw new Error("Pick what to follow under Track first.");
	return target;
}

/** Makes a mask move with what was followed in the clip. It stays where it is at the moment. */
export function tieMaskToTarget({ withSize = true, withTurn = true, ...args }: MaskArgs & { withSize?: boolean; withTurn?: boolean }): void {
	editMask({
		...args,
		change: ({ mask, clip, moment }) => {
			const { track } = targetFor({ clip });
			if (!moment) throw new Error("Only things in a video can be followed.");
			return { ...mask, path: pathForTarget({ track, moment, withSize, withTurn }) };
		},
	});
}

/** The mask stays where it is at the moment. */
export function untieMask(args: MaskArgs): void {
	editMask({ ...args, change: ({ mask }) => ({ ...mask, path: undefined }) });
}

/** An oval fits most things best when it is a little larger than the box around them. */
const ROOM = 1.2;
const SOFTNESS = 0.12;

/** Puts an oval on what was followed: to cut it out, or to keep effects on it. Returns the mask's id. */
export function maskTarget({ purpose, ...args }: ClipArgs & { purpose: "cut" | "effects" }): string {
	const { trackId, clip, masks, moment } = clipWithMasks(args);
	const { box, track } = targetFor({ clip });
	const path = moment && pathForTarget({ track, moment, withSize: true, withTurn: true });
	const pose = path && targetPose({ path, moment });
	if (!path || !pose) throw new Error("Only things in a video can be followed.");
	const mask = buildDefaultMaskInstance({ maskType: "ellipse" });
	if (mask.type !== "ellipse") throw new Error("Ovals are missing.");
	const { height } = args.editor.project.getActive().settings.canvasSize;
	const placed: Mask = {
		...mask,
		path,
		...(purpose === "effects" && { limits: "all" as const }),
		params: {
			...mask.params,
			centerX: pose.x - 0.5,
			centerY: pose.y - 0.5,
			width: box.width * pose.scale * ROOM,
			height: box.height * pose.scale * ROOM,
			rotation: ((pose.rotation % 360) + 360) % 360,
			feather: purpose === "effects" ? Math.round(height * box.height * SOFTNESS) : 0,
		},
	};
	saveMasks({ editor: args.editor, trackId, clipId: args.clipId, masks: [...masks, placed] });
	return placed.id;
}
