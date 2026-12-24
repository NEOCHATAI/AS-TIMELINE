// Agent tools for titles, text looks, motion, sound, scenes and other editors.
// Each one runs the same code as the button for it in the app.

import { type TActionWithOptionalArgs, invokeAction } from "@/actions";
import { splitAtScenes } from "@/analysis/split-at-scenes";
import {
	addBeatMarkers,
	applyVoicePreset,
	autoDuck,
	normalizeClips,
	normalizeMix,
	readMixer,
	removeAutoDuck,
	removeBeatMarkers,
	removeSilences,
	setMasterVolume,
	setTrackAudio,
} from "@/audio-fx/actions";
import { voicePresets } from "@/audio-fx/voice-presets";
import { EFFECT_CATEGORIES } from "@/effects/definitions";
import { effectsRegistry } from "@/effects/registry";
import { graphicsRegistry } from "@/graphics";
import { exportOpenTimeline } from "@/interchange/app/export-project";
import type { ExchangeFormat } from "@/interchange/types";
import { setClipMotion } from "@/motion/clip-params";
import { EDGE_MOTIONS, LOOP_MOTIONS } from "@/motion/presets";
import { type CatalogEntry, listEffects, listTransitions, packsReady } from "@/packs";
import type { ParamDefinition } from "@/params";
import { hasCaptions, restyleCaptions } from "@/subtitles/restyle";
import type { CaptionPlace } from "@/subtitles/styles";
import { CAPTION_STYLES } from "@/subtitles/styles";
import { TEXT_EDGE_PRESETS, TEXT_LOOP_PRESETS } from "@/text/animation/presets";
import { setTextAnimation, setTextLook, type TextAnimationChoice } from "@/text/apply";
import { TEXT_LOOKS } from "@/text/looks";
import { DEFAULT_NEW_ELEMENT_DURATION } from "@/timeline/creation";
import { buildGraphicElement } from "@/timeline/element-utils";
import { CAMERA_MOVES } from "@/space/moves";
import { IS_3D_KEY } from "@/space/clip-params";
import { listTemplates } from "@/templates";
import { insertTitleTemplate, titleTexts } from "@/titles/insert";
import { TITLE_TEMPLATES } from "@/titles/templates";
import { subMediaTime } from "@/wasm";
import {
	core,
	describeClipById,
	describeTimeline,
	type EffectParamInput,
	findClip,
	type Handler,
	handler,
	insertClip,
	requireParams,
	requireProject,
	sceneTracks,
	shortenParam,
	toSeconds,
	toTime,
} from "./project-access";
import { NEEDS_3D, PROPERTIES } from "./properties";

function describeParam(param: ParamDefinition) {
	return {
		key: param.key,
		label: param.label,
		type: param.type,
		default: shortenParam(param.default),
		...("min" in param ? { min: param.min, max: param.max } : {}),
		...(param.type === "select" ? { options: param.options.map(({ value }) => value) } : {}),
	};
}

function describeEntry({ type, name, kind, category, description, params, origin }: CatalogEntry) {
	const effect = kind === "effect" && effectsRegistry.has(type) ? effectsRegistry.get(type) : null;
	return {
		type,
		name,
		category,
		description,
		imported: origin === "imported" || undefined,
		// Grading tools change nothing until they are set; the sample shows one use.
		neutral: effect?.neutral || undefined,
		// Can't go on a clip: for add_effect_layer.
		layerOnly: effect?.layerOnly || undefined,
		sample: effect?.sample,
		params: params.map(describeParam),
	};
}

/** Best matches first: name, then category and keywords, then the description. */
function search({ entries, query }: { entries: readonly CatalogEntry[]; query: string }): CatalogEntry[] {
	const words = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
	const score = ({ type, name, category, keywords, description = "" }: CatalogEntry) =>
		words.reduce((sum, word) => {
			if (`${type} ${name}`.toLowerCase().includes(word)) return sum + 4;
			if ([category, ...keywords].join(" ").toLowerCase().includes(word)) return sum + 2;
			return description.toLowerCase().includes(word) ? sum + 1 : sum;
		}, 0);
	return entries
		.map((entry) => ({ entry, points: score(entry) }))
		.filter(({ points }) => points > 0)
		.sort((a, b) => b.points - a.points)
		.map(({ entry }) => entry);
}

const refs = (elementIds: readonly string[]) => elementIds.map((elementId) => ({ trackId: findClip(elementId).track.id, elementId }));

const named = (items: readonly { id: string; name: string }[]) => items.map(({ id, name }) => ({ id, name }));

const STYLES: Record<string, () => unknown> = {
	titles: () =>
		TITLE_TEMPLATES.map((template) => ({
			id: template.id,
			name: template.name,
			category: template.category,
			seconds: template.seconds,
			fullScreen: template.solid || undefined,
			texts: titleTexts({ template }),
		})),
	text_looks: () => named(TEXT_LOOKS),
	text_animations: () => ({ inAndOut: named(TEXT_EDGE_PRESETS), loop: named(TEXT_LOOP_PRESETS) }),
	motions: () => ({ inAndOut: named(EDGE_MOTIONS), loop: named(LOOP_MOTIONS) }),
	caption_styles: () => named(CAPTION_STYLES),
	voices: () => voicePresets.map(({ id, label }) => ({ id, name: label })),
	templates: () => listTemplates(),
	camera_moves: () => named(CAMERA_MOVES),
	shapes: () =>
		graphicsRegistry
			.getAll()
			.filter(({ hidden }) => !hidden)
			.map(({ id, name, params }) => ({ id, name, params: params.map(describeParam) })),
};

const LIMITS: Partial<Record<string, [number, number]>> = { opacity: [0, 1], volumeDb: [-60, 20], scale: [0.01, 100] };

export const studioHandlers: Record<string, Handler> = {
	find_effects: handler<{ kind?: "effect" | "transition"; query?: string; category?: string; limit?: number }>(
		async ({ kind = "effect", query, category, limit = 20 }) => {
			await packsReady();
			const all = kind === "effect" ? listEffects() : listTransitions();
			const inCategory = category ? all.filter((entry) => entry.category.toLowerCase() === category.toLowerCase()) : all;
			const found = query?.trim() ? search({ entries: inCategory, query }) : [...inCategory];
			return {
				total: found.length,
				categories: [...new Set([...(kind === "effect" ? EFFECT_CATEGORIES : []), ...all.map((entry) => entry.category)])],
				items: found.slice(0, limit).map(describeEntry),
			};
		},
	),

	list_styles: handler<{ kind: string }>(({ kind }) => STYLES[kind]()),

	add_title: handler<{ template: string; start: number; texts?: Record<string, unknown> }>(async ({ template, start, texts = {} }) => {
		requireProject();
		const design = TITLE_TEMPLATES.find(({ id }) => id === template);
		if (!design) throw new Error(`There is no title called "${template}". See list_styles, kind titles.`);
		const names = titleTexts({ template: design }).map(({ name }) => name);
		for (const [name, value] of Object.entries(texts)) {
			if (typeof value !== "string") throw new Error(`The text for "${name}" must be words.`);
			if (!names.some((known) => known.toLowerCase() === name.toLowerCase())) {
				throw new Error(`"${template}" has no text called "${name}". It has: ${names.join(", ")}.`);
			}
		}
		const { elements } = await insertTitleTemplate({
			editor: core(),
			templateId: template,
			startTime: toTime(start),
			texts: texts as Record<string, string>,
		});
		return { clips: elements.map(({ elementId }) => describeClipById(elementId)) };
	}),

	add_shape: handler<{ shape: string; start: number; duration?: number; params?: EffectParamInput; x?: number; y?: number; scale?: number }>(
		({ shape, start, duration, params, x, y, scale }) => {
			requireProject();
			const definition = graphicsRegistry.getAll().find(({ id, hidden }) => id === shape && !hidden);
			if (!definition) throw new Error(`There is no shape called "${shape}". See list_styles, kind shapes.`);
			requireParams({ owner: shape, definitions: definition.params, params });
			const element = buildGraphicElement({
				definitionId: shape,
				startTime: toTime(start),
				params: {
					...params,
					...(x !== undefined && { "transform.positionX": x }),
					...(y !== undefined && { "transform.positionY": y }),
					...(scale !== undefined && { "transform.scaleX": scale, "transform.scaleY": scale }),
				},
			});
			element.duration = duration === undefined ? DEFAULT_NEW_ELEMENT_DURATION : toTime(duration);
			return insertClip({ element });
		},
	),

	style_text: handler<{ elementIds: string[]; look: string }>(({ elementIds, look }) => {
		requireProject();
		const changed = setTextLook({ editor: core(), targets: refs(elementIds), lookId: look });
		if (changed === 0) throw new Error("None of these are text clips.");
		return { changed };
	}),

	set_motion: handler<{ elementIds: string[] } & TextAnimationChoice & { speed?: number }>(({ elementIds, speed, ...choice }) => {
		requireProject();
		const editor = core();
		const targets = refs(elementIds);
		const isText = ({ elementId }: { elementId: string }) => findClip(elementId).element.type === "text";
		const texts = targets.filter(isText);
		const others = targets.filter((target) => !isText(target));
		if (texts.length > 0 && others.length > 0) {
			throw new Error("Text and other clips have different motions. Set them in separate calls.");
		}
		const changed =
			texts.length > 0 ? setTextAnimation({ editor, targets: texts, ...choice }) : setClipMotion({ editor, targets: others, speed, ...choice });
		if (changed === 0) throw new Error("These clips can't move: sound and effect layers have no picture.");
		return { changed };
	}),

	animate_property: handler<{
		elementId: string;
		property: keyof typeof PROPERTIES | "scale";
		keyframes: Array<{ time: number; value: number }>;
	}>(({ elementId, property, keyframes }) => {
		requireProject();
		const { track, element } = findClip(elementId);
		const isSound = property === "volumeDb";
		if (element.type === "effect" || (isSound ? element.type !== "video" && element.type !== "audio" : element.type === "audio")) {
			throw new Error(`${property} doesn't apply to ${element.type === "effect" ? "an effect layer" : `a ${element.type} clip`}.`);
		}
		const [min, max] = LIMITS[property] ?? [Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY];
		const end = element.startTime + element.duration;
		for (const { time, value } of keyframes) {
			if (value < min || value > max) throw new Error(`${property} must be from ${min} to ${max}.`);
			const at = toTime(time);
			if (at < element.startTime || at > end) {
				throw new Error(`Keyframe time ${time}s is outside the clip (${toSeconds(element.startTime)}s to ${toSeconds(end)}s).`);
			}
		}
		if (NEEDS_3D.includes(property) && element.params[IS_3D_KEY] !== true) throw new Error(`${property} needs a 3D layer. Turn that on first: update_clip with threeD true.`);
		const paths = property === "scale" ? ["transform.scaleX", "transform.scaleY"] : [PROPERTIES[property]];
		core().timeline.upsertKeyframes({
			keyframes: paths.flatMap((propertyPath) =>
				keyframes.map(({ time, value }) => ({
					trackId: track.id,
					elementId,
					propertyPath,
					time: subMediaTime({ a: toTime(time), b: element.startTime }),
					value,
				})),
			),
		});
		return { elementId, property, keyframes: keyframes.length };
	}),

	style_captions: handler<{ style: string; place?: CaptionPlace; size?: number; maxChars?: number; maxLines?: number }>(
		({ style, size, ...look }) => {
			requireProject();
			if (!CAPTION_STYLES.some(({ id }) => id === style)) {
				throw new Error(`There is no caption style "${style}". It can be: ${CAPTION_STYLES.map(({ id }) => id).join(", ")}.`);
			}
			if (!hasCaptions(sceneTracks())) throw new Error("There are no captions yet. Use transcribe with addCaptions, or add_captions.");
			return { captions: restyleCaptions({ editor: core(), look: { styleId: style, scale: size, ...look } }) };
		},
	),

	set_mixer: handler<{ masterVolumeDb?: number; trackId?: string; volumeDb?: number; pan?: number; solo?: boolean; muted?: boolean }>(
		({ masterVolumeDb, trackId, ...patch }) => {
			requireProject();
			const given = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
			if (Object.keys(given).length > 0 && !trackId) throw new Error("Pass trackId for a track's volume, pan, solo or mute.");
			if (trackId && Object.keys(given).length > 0) setTrackAudio({ trackId, ...given });
			if (masterVolumeDb !== undefined) setMasterVolume({ volumeDb: masterVolumeDb });
			return readMixer();
		},
	),

	set_voice: handler<{ elementIds: string[]; preset: string }>(({ elementIds, preset }) => {
		requireProject();
		applyVoicePreset({ elementIds, presetId: preset });
		return { changed: elementIds.length };
	}),

	remove_silences: handler<{ elementIds: string[]; thresholdDb?: number; minSeconds?: number; paddingSeconds?: number }>(async (args) => {
		requireProject();
		return removeSilences(args);
	}),

	duck_music: handler<{ musicIds?: string[]; voiceIds?: string[]; amountDb?: number; remove?: boolean }>(async ({ remove, ...options }) => {
		requireProject();
		if (!remove) return autoDuck(options);
		if (!options.musicIds?.length) throw new Error("Pass musicIds to say which clips to bring back up.");
		removeAutoDuck({ elementIds: options.musicIds });
		return { changed: options.musicIds.length };
	}),

	normalize_audio: handler<{ targetLufs?: number; elementIds?: string[] }>(async ({ targetLufs = -14, elementIds }) => {
		requireProject();
		return elementIds?.length ? { clips: await normalizeClips({ elementIds, targetLufs }) } : normalizeMix({ targetLufs });
	}),

	mark_beats: handler<{ elementIds?: string[]; every?: number; remove?: boolean }>(async ({ remove, ...options }) => {
		requireProject();
		if (!remove) return addBeatMarkers(options);
		removeBeatMarkers();
		return { markers: 0 };
	}),

	split_at_scenes: handler<{ elementId: string; sensitivity?: number }>(async ({ elementId, sensitivity }) => {
		requireProject();
		return splitAtScenes({ editor: core(), trackId: findClip(elementId).track.id, elementId, sensitivity });
	}),

	// The shell checks the path first and writes the text there afterwards.
	export_timeline: handler<{ format: ExchangeFormat; mediaFolder?: string }>(async ({ format, mediaFolder }) => {
		requireProject();
		const { text, warnings } = await exportOpenTimeline({ format, mediaFolder });
		return { text, warnings };
	}),

	press: handler<{ action: string; elementIds?: string[] }>(async ({ action, elementIds }) => {
		requireProject();
		if (elementIds) core().selection.setSelectedElements({ elements: refs(elementIds) });
		// Buttons read the selection the way the window shows it.
		await new Promise((resolve) => setTimeout(resolve, 60));
		invokeAction(action as TActionWithOptionalArgs);
		await new Promise((resolve) => setTimeout(resolve, 120));
		return describeTimeline();
	}),
};
