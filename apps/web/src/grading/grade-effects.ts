// The colour tools on a clip as plain lists: where each one goes, and how a
// setting is written so that it's seen.

import { cloneAnimations, setChannel } from "@/animation";
import { buildEffectParamPath, parseEffectParamPath, resolveEffectParamsAtTime } from "@/animation/effect-param-channel";
import type { ElementAnimations } from "@/animation/types";
import { effectsRegistry } from "@/effects/registry";
import type { Effect } from "@/effects/types";
import type { ParamValues } from "@/params";
import { buildDefaultParamValues } from "@/params/registry";
import type { GraphicElement, ImageElement, StickerElement, TimelineElement, VideoElement } from "@/timeline";
import { generateUUID } from "@/utils/id";
import { GRADE_ORDER } from "./presets";

export type GradableElement = VideoElement | ImageElement | GraphicElement | StickerElement;

export const isGradable = (element: TimelineElement | undefined): element is GradableElement =>
	element?.type === "video" || element?.type === "image" || element?.type === "graphic" || element?.type === "sticker";

export const isGradeTool = (effect: Effect): boolean => GRADE_ORDER.includes(effect.type);

const rank = (type: string) => {
	const index = GRADE_ORDER.indexOf(type);
	return index < 0 ? GRADE_ORDER.length : index;
};

/** Puts a grading effect where it belongs, before any creative effects. */
export function insertInOrder(effects: Effect[], effect: Effect): Effect[] {
	const at = effects.findIndex((other) => rank(other.type) > rank(effect.type));
	return at < 0 ? [...effects, effect] : [...effects.slice(0, at), effect, ...effects.slice(at)];
}

type Graded = Pick<GradableElement, "effects" | "animations">;

/**
 * Sets some settings of one colour tool, adding the tool if the clip hasn't got it. Keyframes on
 * those settings go: they would hide the new value.
 */
export function withSettings({ element, type, settings }: { element: Graded; type: string; settings: ParamValues }): Graded {
	const effects = element.effects ?? [];
	const existing = effects.find((effect) => effect.type === type);
	if (!existing) {
		const params = { ...buildDefaultParamValues(effectsRegistry.get(type).params), ...settings };
		return { effects: insertInOrder(effects, { id: generateUUID(), type, enabled: true, params }), animations: element.animations };
	}
	let { animations } = element;
	for (const paramKey of Object.keys(settings)) {
		const propertyPath = buildEffectParamPath({ effectId: existing.id, paramKey });
		if (animations?.[propertyPath]) animations = setChannel({ animations, propertyPath, channel: undefined });
	}
	return {
		effects: effects.map((effect) => (effect === existing ? { ...effect, enabled: true, params: { ...effect.params, ...settings } } : effect)),
		animations,
	};
}

/** A colour tool's settings as they are at a moment of the clip, defaults included. */
export function settingsAt({ element, type, localTime }: { element: Graded; type: string; localTime: number }): ParamValues {
	const defaults = buildDefaultParamValues(effectsRegistry.get(type).params);
	const effect = element.effects?.find((item) => item.type === type);
	if (!effect) return defaults;
	return { ...defaults, ...resolveEffectParamsAtTime({ effectId: effect.id, params: effect.params, animations: element.animations, localTime }) };
}

/** The second clip with the first one's colour tools, keyframes included. Its other effects stay. */
export function carryGrade({ from, to }: { from: Graded; to: Graded }): Graded {
	const copies = new Map((from.effects ?? []).filter(isGradeTool).map((effect) => [effect.id, { ...effect, id: generateUUID(), params: { ...effect.params } }]));
	const replaced = new Set((to.effects ?? []).filter(isGradeTool).map(({ id }) => id));
	const animations: ElementAnimations = {};
	for (const [path, channel] of Object.entries(to.animations ?? {})) {
		const parsed = parseEffectParamPath({ propertyPath: path });
		if (!parsed || !replaced.has(parsed.effectId)) animations[path] = channel;
	}
	for (const [path, channel] of Object.entries(cloneAnimations({ animations: from.animations, shouldRegenerateKeyframeIds: true }) ?? {})) {
		const parsed = parseEffectParamPath({ propertyPath: path });
		const copy = parsed && copies.get(parsed.effectId);
		if (copy) animations[buildEffectParamPath({ effectId: copy.id, paramKey: parsed.paramKey })] = channel;
	}
	return {
		effects: [...copies.values()].reduce(insertInOrder, (to.effects ?? []).filter((effect) => !isGradeTool(effect))),
		animations: Object.keys(animations).length > 0 ? animations : undefined,
	};
}
