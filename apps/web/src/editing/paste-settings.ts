// Giving one clip the look and settings of another, in groups a person can pick from.

import { cloneAnimations } from "@/animation";
import { parseEffectParamPath } from "@/animation/effect-param-channel";
import { parseGraphicParamPath } from "@/animation/graphic-param-channel";
import type { ElementAnimations } from "@/animation/types";
import { effectsRegistry } from "@/effects";
import type { Effect } from "@/effects/types";
import { GRADE_ORDER } from "@/grading/presets";
import { getGraphicDefinition } from "@/graphics";
import { LOTTIE_GRAPHIC_ID } from "@/graphics/definitions/lottie";
import { motionParams } from "@/motion/params";
import type { ParamDefinition, ParamValue, ParamValues } from "@/params";
import { getBuiltInElementParams } from "@/params/registry";
import { fitRamp, footageLength, getSourceTimeAtClipTime, reverseFootage } from "@/retime";
import { canElementHaveAudio, isMaskableElement, isRetimableElement, isVisualElement } from "@/timeline/element-utils";
import type { CreateTimelineElement, ElementType, RetimableElement, TimelineElement } from "@/timeline/types";
import { generateUUID } from "@/utils/id";

export const SETTINGS_GROUPS = [
	{ id: "transform", label: "Position, size and opacity" },
	{ id: "style", label: "Text or shape style" },
	{ id: "color", label: "Color" },
	{ id: "effects", label: "Effects" },
	{ id: "masks", label: "Masks" },
	{ id: "motion", label: "Motion" },
	{ id: "sound", label: "Volume and sound" },
	{ id: "speed", label: "Speed" },
] as const;

export type SettingsGroup = (typeof SETTINGS_GROUPS)[number]["id"];

/** Changes how long a clip is, so it is only pasted when asked for. */
export const TIMING_GROUP: SettingsGroup = "speed";

/** What a clip says or has been silenced for is its own, not part of its look. */
const NEVER_PASTED = new Set(["content", "karaoke.timing", "muted"]);

type Clip = TimelineElement;

/** A copied clip has no id. It needs none here, but one makes it a clip like any other. */
export const asClip = (copied: CreateTimelineElement): Clip => ({ ...copied, id: "copied" }) as Clip;

/** The groups both clips have. */
export function sharedGroups({ from, to }: { from: Clip; to: Clip }): SettingsGroup[] {
	const both = (has: (clip: Clip) => boolean) => has(from) && has(to);
	const isShared: Record<SettingsGroup, boolean> = {
		transform: both(isVisualElement),
		style: hasSameStyle(from, to),
		color: both(isVisualElement),
		effects: both(isVisualElement),
		masks: both(isMaskableElement),
		motion: both(isVisualElement),
		sound: both(canElementHaveAudio),
		speed: both(isRetimableElement),
	};
	return SETTINGS_GROUPS.flatMap(({ id }) => (isShared[id] ? [id] : []));
}

function hasSameStyle(a: Clip, b: Clip): boolean {
	if (a.type === "text") return b.type === "text";
	// A Lottie file is kept in the settings: that is what it shows, not how it looks.
	if (a.type === "graphic") return b.type === "graphic" && a.definitionId === b.definitionId && a.definitionId !== LOTTIE_GRAPHIC_ID;
	return a.type === "effect" && b.type === "effect" && a.effectType === b.effectType;
}

/** Whether anything in a group was changed on a clip. */
export function isGroupChanged({ clip, group }: { clip: Clip; group: SettingsGroup }): boolean {
	if (group === "speed") {
		if (!isRetimableElement(clip) || !clip.retime) return false;
		const { rate, curve, reverse, smooth } = clip.retime;
		return rate !== 1 || Boolean(curve) || Boolean(reverse) || (smooth ?? "off") !== "off";
	}
	if (group === "masks") return isMaskableElement(clip) && (clip.masks?.length ?? 0) > 0;
	if (group === "effects" || group === "color") return effectsOf(clip).some((effect) => groupOfEffect(effect) === group);
	const defaults = defaultsOf(clip);
	const isSet = Object.entries(clip.params).some(
		([key, value]) => groupOfParam({ clip, key }) === group && value !== undefined && value !== (defaults.get(key) ?? value),
	);
	return isSet || Object.keys(clip.animations ?? {}).some((path) => groupOfPath({ clip, path }) === group);
}

/** What to change on `to` so that it has these settings of `from`. */
export function settingsPatch({ from, to, groups }: { from: Clip; to: Clip; groups: ReadonlySet<SettingsGroup> }): Partial<Clip> {
	const pasted = new Set(sharedGroups({ from, to }).filter((group) => groups.has(group)));
	const { effects, ids } = mergeEffects({ from, to, groups: pasted });
	return {
		params: mergeParams({ from, to, groups: pasted }),
		animations: mergeAnimations({ from, to, groups: pasted, effectIds: ids }),
		...((pasted.has("effects") || pasted.has("color")) && { effects }),
		...(pasted.has("masks") && isMaskableElement(from) && {
			// Pasted effects have new ids. A mask that limits one has to point at the new one.
			masks: from.masks?.map((mask) => ({ ...structuredClone(mask), id: generateUUID(), limits: Array.isArray(mask.limits) ? mask.limits.map((id) => ids.get(id) ?? id) : mask.limits })),
		}),
		...(pasted.has("speed") && isRetimableElement(from) && isRetimableElement(to) && speedPatch({ from, to })),
	} as Partial<Clip>;
}

function mergeParams({ from, to, groups }: { from: Clip; to: Clip; groups: ReadonlySet<SettingsGroup> }): ParamValues {
	const defaults = defaultsOf(to);
	const changes: ParamValues = {};
	for (const key of new Set([...Object.keys(from.params), ...Object.keys(to.params)])) {
		const group = groupOfParam({ clip: to, key });
		if (!group || !groups.has(group)) continue;
		// A setting the copied clip never got stands at its default.
		const value: ParamValue | undefined = from.params[key] ?? defaults.get(key);
		if (value !== undefined && value !== to.params[key]) changes[key] = value;
	}
	return changes;
}

function mergeAnimations({
	from,
	to,
	groups,
	effectIds,
}: {
	from: Clip;
	to: Clip;
	groups: ReadonlySet<SettingsGroup>;
	effectIds: ReadonlyMap<string, string>;
}): ElementAnimations | undefined {
	const isPasted = (clip: Clip, path: string) => {
		const group = groupOfPath({ clip, path });
		return group !== null && groups.has(group);
	};
	const pick = (clip: Clip, keep: (path: string) => boolean): ElementAnimations =>
		Object.fromEntries(Object.entries(clip.animations ?? {}).filter(([path]) => keep(path)));

	const own = pick(to, (path) => !isPasted(to, path));
	const pasted = cloneAnimations({ animations: pick(from, (path) => isPasted(from, path)), shouldRegenerateKeyframeIds: true });
	const merged = { ...own };
	for (const [path, channel] of Object.entries(pasted ?? {})) {
		const effect = parseEffectParamPath({ propertyPath: path });
		const id = effect && effectIds.get(effect.effectId);
		merged[id ? path.replace(effect.effectId, id) : path] = channel;
	}
	return Object.keys(merged).length > 0 ? merged : undefined;
}

/** The copied effects take the place of the ones in their group. Color comes first, as when grading. */
function mergeEffects({ from, to, groups }: { from: Clip; to: Clip; groups: ReadonlySet<SettingsGroup> }): {
	effects: Effect[];
	ids: Map<string, string>;
} {
	const ids = new Map<string, string>();
	const copies = (group: SettingsGroup) =>
		groups.has(group)
			? effectsOf(from)
					.filter((effect) => groupOfEffect(effect) === group)
					.map((effect) => {
						const id = generateUUID();
						ids.set(effect.id, id);
						return { ...structuredClone(effect), id };
					})
			: [];
	const kept = effectsOf(to).filter((effect) => !groups.has(groupOfEffect(effect)));
	return { effects: [...copies("color"), ...kept, ...copies("effects")], ids };
}

function speedPatch({ from, to }: { from: RetimableElement; to: RetimableElement }): Partial<RetimableElement> {
	const isTurned = Boolean(from.retime?.reverse) !== Boolean(to.retime?.reverse);
	const trims = isTurned ? { ...reverseFootage(to), sourceDuration: footageLength(to) } : {};
	const span = (clip: RetimableElement) => getSourceTimeAtClipTime({ clipTime: clip.duration, retime: clip.retime });
	// A ramp stretches over the whole clip, whatever its length was on the other one.
	const curve =
		from.retime?.curve &&
		fitRamp({ points: from.retime.curve.map(({ at, rate }) => ({ at: at / span(from), rate })), sourceSpan: span(to) });
	return { ...trims, retime: from.retime && { ...from.retime, curve } } as Partial<RetimableElement>;
}

const effectsOf = (clip: Clip): readonly Effect[] => (isVisualElement(clip) ? (clip.effects ?? []) : []);

function groupOfEffect({ type }: Effect): "color" | "effects" {
	const isColor = GRADE_ORDER.includes(type) || (effectsRegistry.has(type) && effectsRegistry.get(type).category === "Color grading");
	return isColor ? "color" : "effects";
}

function groupOfParam({ clip, key }: { clip: Clip; key: string }): SettingsGroup | null {
	if (NEVER_PASTED.has(key)) return null;
	if (key.startsWith("transform.") || key === "opacity" || key === "blendMode") return "transform";
	if (key.startsWith("motion.") || /^animate(In|Out|Loop)?(\.|$)/.test(key)) return "motion";
	if (key === "volume" || key.startsWith("audio.")) return "sound";
	return clip.type === "text" || clip.type === "graphic" || clip.type === "effect" ? "style" : null;
}

function groupOfPath({ clip, path }: { clip: Clip; path: string }): SettingsGroup | null {
	const effect = parseEffectParamPath({ propertyPath: path });
	if (effect) {
		const owner = effectsOf(clip).find(({ id }) => id === effect.effectId);
		return owner ? groupOfEffect(owner) : null;
	}
	return parseGraphicParamPath({ propertyPath: path }) ? "style" : groupOfParam({ clip, key: path });
}

const defaultsByType = new Map<string, Map<string, ParamValue>>();

/** What the settings of a clip are when nobody touched them. */
export function defaultsOf(clip: Clip): ReadonlyMap<string, ParamValue> {
	const id = clip.type === "graphic" ? `graphic:${clip.definitionId}` : clip.type === "effect" ? `effect:${clip.effectType}` : clip.type;
	let defaults = defaultsByType.get(id);
	if (!defaults) {
		defaults = new Map([...builtIn(clip.type), ...ownParams(clip)].map((param) => [param.key, param.default]));
		defaultsByType.set(id, defaults);
	}
	return defaults;
}

const builtIn = (type: ElementType): readonly ParamDefinition[] => [...motionParams, ...getBuiltInElementParams({ type })];

function ownParams(clip: Clip): readonly ParamDefinition[] {
	if (clip.type === "graphic") return getGraphicDefinition({ definitionId: clip.definitionId }).params;
	if (clip.type === "effect" && effectsRegistry.has(clip.effectType)) return effectsRegistry.get(clip.effectType).params;
	return [];
}