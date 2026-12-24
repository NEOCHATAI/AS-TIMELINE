// Agent tools for clips that work together: one inside another, one moving with
// another, motion blur and masks.

import { addController, putVideoInsideText, setMatte, setMotionBlur, setParent, setShutterAngle } from "@/compositing/actions";
import { shutterAngleOf } from "@/compositing/motion-blur";
import type { MatteMode } from "@/compositing/types";
import { addMask, changeMask, type MaskChange, maskTarget, tieMaskToTarget, untieMask } from "@/masks/actions";
import type { MaskMode, MaskType } from "@/masks/types";
import { core, describeClipById, findClip, type Handler, handler, requireProject, sceneTracks, toTime } from "./project-access";

const refOf = (elementId: string) => ({ trackId: findClip(elementId).track.id, elementId });
const optionalTime = (time: number | undefined) => (time === undefined ? undefined : toTime(time));

interface MaskInput {
	params?: Record<string, number | string | boolean>;
	mode?: MaskMode;
	use?: "cut" | "effects";
	effectIds?: string[];
	withSize?: boolean;
	withTurn?: boolean;
	time?: number;
}

function changeFrom({ params, mode, use, effectIds, withSize, withTurn }: MaskInput): MaskChange {
	for (const [key, value] of Object.entries(params ?? {})) {
		if (!["number", "string", "boolean"].includes(typeof value)) throw new Error(`The mask setting "${key}" has to be a number, a text or true or false.`);
	}
	if (use === "cut" && effectIds) throw new Error('effectIds goes with use "effects".');
	const limits = effectIds ?? (use === "effects" ? "all" : use === "cut" ? null : undefined);
	return { params, mode, limits, withSize, withTurn };
}

/** The proportions a new mask starts from. */
function sizeOf(elementId: string) {
	const { element } = findClip(elementId);
	const asset = "mediaId" in element ? core().media.getAssets().find(({ id }) => id === element.mediaId) : undefined;
	return asset?.width && asset.height ? { width: asset.width, height: asset.height } : undefined;
}

export const compositingHandlers: Record<string, Handler> = {
	set_matte: handler<{ elementId: string; mode: MatteMode | "off"; stencilId?: string }>(({ elementId, mode, stencilId }) => {
		requireProject();
		findClip(elementId);
		if (stencilId !== undefined) findClip(stencilId);
		setMatte({ editor: core(), clipId: elementId, choice: mode === "off" ? null : { mode, stencilId } });
		return describeClipById(elementId);
	}),

	put_video_inside_text: handler<{ elementIds: string[] }>(({ elementIds }) => {
		requireProject();
		const clipsInside = putVideoInsideText({ editor: core(), clips: elementIds.map(refOf) });
		return { clipsInside, clips: elementIds.map(describeClipById) };
	}),

	set_parent: handler<{ elementIds: string[]; parentId?: string; time?: number }>(({ elementIds, parentId, time }) => {
		requireProject();
		for (const id of parentId === undefined ? elementIds : [...elementIds, parentId]) findClip(id);
		setParent({ editor: core(), clipIds: elementIds, parentId: parentId ?? null, time: optionalTime(time) });
		return { clips: elementIds.map(describeClipById) };
	}),

	add_controller: handler<{ elementIds: string[]; time?: number }>(({ elementIds, time }) => {
		requireProject();
		for (const id of elementIds) findClip(id);
		const { elementId } = addController({ editor: core(), clipIds: elementIds, time: optionalTime(time) });
		return { controller: describeClipById(elementId), clips: elementIds.map(describeClipById) };
	}),

	set_motion_blur: handler<{ elementIds?: string[]; on?: boolean; shutterAngle?: number }>(({ elementIds, on = true, shutterAngle }) => {
		requireProject();
		if (!elementIds && shutterAngle === undefined) throw new Error("Pass elementIds, shutterAngle or both.");
		const editor = core();
		for (const id of elementIds ?? []) findClip(id);
		if (shutterAngle !== undefined) setShutterAngle({ editor, angle: shutterAngle });
		const clipsChanged = elementIds ? setMotionBlur({ editor, clipIds: elementIds, isOn: on }) : 0;
		return { clipsChanged, shutterAngle: shutterAngleOf(sceneTracks()) };
	}),

	add_mask: handler<MaskInput & { elementId: string; type: MaskType }>(({ elementId, type, time, ...input }) => {
		requireProject();
		findClip(elementId);
		const maskId = addMask({ editor: core(), clipId: elementId, type, change: changeFrom(input), elementSize: sizeOf(elementId), time: optionalTime(time) });
		return { maskId, clip: describeClipById(elementId) };
	}),

	change_mask: handler<MaskInput & { elementId: string; maskId: string; remove?: boolean }>(({ elementId, maskId, remove, time, ...input }) => {
		requireProject();
		const { track, element } = findClip(elementId);
		if (remove) {
			if (!("masks" in element) || !element.masks?.some(({ id }) => id === maskId)) throw new Error("That mask isn't on this clip.");
			core().timeline.removeMask({ trackId: track.id, elementId, maskId });
		} else {
			changeMask({ editor: core(), clipId: elementId, maskId, change: changeFrom(input), time: optionalTime(time) });
		}
		return describeClipById(elementId);
	}),

	mask_target: handler<{ elementId: string; use: "cut" | "effects"; time?: number }>(({ elementId, use, time }) => {
		requireProject();
		findClip(elementId);
		const maskId = maskTarget({ editor: core(), clipId: elementId, purpose: use, time: optionalTime(time) });
		return { maskId, clip: describeClipById(elementId) };
	}),

	tie_mask: handler<{ elementId: string; maskId: string; tied?: boolean; withSize?: boolean; withTurn?: boolean; time?: number }>(
		({ elementId, maskId, tied = true, withSize, withTurn, time }) => {
			requireProject();
			findClip(elementId);
			const at = { editor: core(), clipId: elementId, maskId, time: optionalTime(time) };
			if (tied) tieMaskToTarget({ ...at, withSize, withTurn });
			else untieMask(at);
			return describeClipById(elementId);
		},
	),
};
