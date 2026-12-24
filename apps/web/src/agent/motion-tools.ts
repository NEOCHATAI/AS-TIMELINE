// Agent tools for steadying, following things in the picture, the 3D camera
// and formulas. Each one runs the same code as the button for it in the app.

import { buildEffectParamPath } from "@/animation/effect-param-channel";
import { buildGraphicParamPath } from "@/animation/graphic-param-channel";
import type { AnimationPath } from "@/animation/types";
import { cutOutClip, cutOutPicture, setCutout } from "@/cutout/actions";
import type { CutoutModelId } from "@/cutout/types";
import { effectsRegistry } from "@/effects/registry";
import { setExpression } from "@/expressions/apply";
import { attachToTarget, canvasSize, centreTarget, followedClip, followTarget, hideTarget, steadyClip, stopSteadying } from "@/follow/actions";
import { useFollowStore } from "@/follow/follow-store";
import { targetPath } from "@/follow/target-path";
import type { ParamValues } from "@/params";
import { CAMERA_TYPE } from "@/space/camera-effect";
import { applyCameraMove, CAMERA_MOVES } from "@/space/moves";
import type { EffectElement, TimelineElement, VideoElement } from "@/timeline";
import { buildEffectElement } from "@/timeline/element-utils";
import type { FractionBox } from "@/tracking/types";
import { mediaTime, subMediaTime } from "@/wasm";
import { core, describeClipById, type EffectParamInput, findClip, type Handler, handler, insertClip, requireEffectParams, requireProject, toSeconds, toTime } from "./project-access";
import { PROPERTIES } from "./properties";

/** What is done with a target once it has been followed. */
type FollowUse = "report" | "attach" | "blur" | "pixels" | "black" | "center";

function findVideo(elementId: string): { trackId: string; clip: VideoElement } {
	const { track, element } = findClip(elementId);
	if (element.type !== "video") throw new Error(`Only video clips can do this; ${elementId} is a ${element.type} clip.`);
	return { trackId: track.id, clip: element };
}

const isVisual = (element: TimelineElement): element is Exclude<TimelineElement, { type: "audio" | "effect" }> => element.type !== "audio" && element.type !== "effect";

const round = (value: number) => Math.round(value * 10) / 10;

/** At most `most` moments, the first and the last among them. */
function thin<T>({ items, most }: { items: readonly T[]; most: number }): T[] {
	if (items.length <= most) return [...items];
	return Array.from({ length: most }, (_, index) => items[Math.round((index * (items.length - 1)) / (most - 1))]);
}

export const motionHandlers: Record<string, Handler> = {
	stabilize_clip: handler<{ elementId: string; mode?: "smooth" | "lock"; smoothness?: number; maxZoom?: number; remove?: boolean }>(
		async ({ elementId, mode = "smooth", smoothness = 50, maxZoom = 25, remove }) => {
			requireProject();
			const editor = core();
			const { trackId, clip } = findVideo(elementId);
			if (remove) {
				stopSteadying({ editor, trackId, clip });
				return { elementId, stabilized: false };
			}
			const { from, to } = await steadyClip({ editor, clip, mode, smoothness, maxZoom });
			return { elementId, stabilized: true, mode, smoothness, maxZoom, sourceFrom: round(from), sourceTo: round(to) };
		},
	),

	cut_out: handler<{ elementId: string; subject?: CutoutModelId; edge?: number; softness?: number; keepBackground?: boolean; remove?: boolean }>(
		async ({ elementId, subject, edge, softness, keepBackground, remove }) => {
			requireProject();
			const editor = core();
			const { element } = findClip(elementId);
			if (element.type === "image") {
				if (remove) throw new Error("A cut-out photo is a new picture. Use undo to get the photo back.");
				const { id: mediaId, name } = await cutOutPicture({ editor, clip: element, model: subject ?? "people" });
				return { elementId, cutOut: true, mediaId, name };
			}
			const { trackId, clip } = findVideo(elementId);
			if (remove) {
				setCutout({ editor, trackId, clipId: clip.id, cutout: undefined });
				return { elementId, cutOut: false };
			}
			const made = await cutOutClip({ editor, clip, model: subject ?? clip.cutout?.model ?? "people" });
			const cutout = { ...made, grow: edge ?? made.grow, soften: softness ?? made.soften, isInverted: keepBackground ?? made.isInverted };
			if (edge !== undefined || softness !== undefined || keepBackground !== undefined) setCutout({ editor, trackId: findVideo(elementId).trackId, clipId: clip.id, cutout });
			return { elementId, cutOut: true, subject: cutout.model, edge: cutout.grow, softness: cutout.soften, keepBackground: cutout.isInverted };
		},
	),

	track_object: handler<{
		elementId: string;
		time: number;
		box: FractionBox;
		use?: FollowUse;
		riderId?: string;
		onTop?: boolean;
		withSize?: boolean;
		withTurn?: boolean;
	}>(async ({ elementId, time, box, use = "report", riderId, onTop, withSize, withTurn }) => {
		requireProject();
		const editor = core();
		const at = toTime(time);
		const { clip } = findVideo(elementId);
		if (at < clip.startTime || at > clip.startTime + clip.duration) {
			throw new Error(`Time ${time}s is outside the clip (${toSeconds(clip.startTime)}s to ${toSeconds(clip.startTime + clip.duration)}s).`);
		}
		if (box.x + box.width > 1.001 || box.y + box.height > 1.001) throw new Error("The box goes over the edge of the picture. Its sides are fractions from 0 to 1.");
		if (use === "attach" && !riderId) throw new Error("Pass riderId: the clip that should move along.");
		if (riderId && !isVisual(findClip(riderId).element)) throw new Error("Only clips with a picture can move along.");

		const target = await followTarget({ editor, clip, box, localTime: subMediaTime({ a: at, b: clip.startTime }) });
		// It took a while, and the person may have edited the clip.
		const { trackId, clip: now } = findVideo(elementId);
		useFollowStore.getState().setTarget({ clipId: now.id, target });
		const ref = { editor, trackId, clip: now, target };
		let effectId: string | undefined;
		if (use === "attach" && riderId) {
			const { track, element } = findClip(riderId);
			if (isVisual(element)) attachToTarget({ ...ref, rider: { trackId: track.id, element }, time: at, isOnTop: onTop, withSize, withTurn });
		} else if (use === "center") {
			centreTarget(ref);
		} else if (use !== "report" && use !== "attach") {
			({ effectId } = hideTarget({ ...ref, look: use }));
		}
		const path = targetPath(followedClip(ref));
		const canvas = canvasSize(editor);
		return {
			followedFrom: path.length > 0 ? toSeconds(path[0].time) : null,
			followedTo: path.length > 0 ? toSeconds(path[path.length - 1].time) : null,
			timesLost: target.track.lostAt?.length ?? 0,
			effectId,
			canvas: { width: canvas.width, height: canvas.height },
			// Pixels from the canvas centre, the way animate_property takes them.
			path: thin({ items: path, most: 24 }).map((moment) => ({ time: toSeconds(moment.time), x: round(moment.at.x), y: round(moment.at.y), size: Number(moment.scale.toFixed(3)), turn: round(moment.rotation) })),
		};
	}),

	add_camera: handler<{ start: number; duration?: number; move?: string; settings?: EffectParamInput }>(({ start, duration, move: moveId, settings }) => {
		requireProject();
		requireEffectParams(CAMERA_TYPE, settings);
		const move = CAMERA_MOVES.find(({ id }) => id === moveId);
		if (moveId && !move) throw new Error(`There is no camera move "${moveId}". It can be: ${CAMERA_MOVES.map(({ id }) => id).join(", ")}.`);
		const element = buildEffectElement({ effectType: CAMERA_TYPE, startTime: toTime(start), duration: duration === undefined ? undefined : toTime(duration) });
		const params: ParamValues = { ...element.params, ...settings };
		const length = mediaTime({ ticks: element.duration });
		const moved = move ? applyCameraMove({ move, params, animations: undefined, duration: length, canvas: canvasSize(core()) }) : { params, animations: undefined };
		return insertClip({ element: { ...element, ...moved } });
	}),

	set_formula: handler<{ elementId: string; property?: keyof typeof PROPERTIES | "scale"; effectId?: string; param?: string; formula: string }>(
		({ elementId, property, effectId, param, formula }) => {
			requireProject();
			const { track, element } = findClip(elementId);
			for (const propertyPath of pathsOf({ element, property, effectId, param })) {
				setExpression({ editor: core(), trackId: track.id, elementId, propertyPath, expression: formula });
			}
			return describeClipById(elementId);
		},
	),
};

/** The settings a tool means: one of the clip's own, one of an effect on it, or one of an effect layer. */
function pathsOf({ element, property, effectId, param }: { element: TimelineElement; property?: keyof typeof PROPERTIES | "scale"; effectId?: string; param?: string }): AnimationPath[] {
	if (property && param) throw new Error("Pass either property or param, not both.");
	if (property) return property === "scale" ? ["transform.scaleX", "transform.scaleY"] : [PROPERTIES[property]];
	if (!param) throw new Error("Pass property, or param for a setting of an effect.");
	return [effectSetting({ element, effectId, param }).propertyPath];
}

/** One setting of an effect, on a clip or on an effect layer (which has no effectId). */
export function effectSetting({ element, effectId, param }: { element: TimelineElement; effectId?: string; param: string }) {
	const onClip = "effects" in element ? element.effects?.find(({ id }) => id === effectId) : undefined;
	const layer: EffectElement | null = element.type === "effect" ? element : null;
	const type = onClip?.type ?? layer?.effectType;
	if (!type) throw new Error(effectId ? `Clip ${element.id} has no effect ${effectId}.` : "Pass effectId to say which effect of this clip is meant.");
	const definition = effectsRegistry.get(type).params.find(({ key }) => key === param);
	if (!definition) throw new Error(`${type} has no parameter "${param}".`);
	if (definition.keyframable === false || (definition.type === "text" && definition.widget)) throw new Error(`${param} can't be animated.`);
	const propertyPath: AnimationPath = onClip ? buildEffectParamPath({ effectId: onClip.id, paramKey: param }) : buildGraphicParamPath({ paramKey: param });
	return { type, definition, propertyPath };
}
