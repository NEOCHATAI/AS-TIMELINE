// Turns a plan into tracks of the editor. All new tracks go on top of what is
// there, and nothing that exists is moved.

import { buildDefaultEffectInstance } from "@/effects";
import { effectsRegistry } from "@/effects/registry";
import type { Effect } from "@/effects/types";
import type { Mask, RectangleMaskParams } from "@/masks/types";
import type { CreateTimelineElement, GraphicTrack, OverlayTrack, SceneTracks, TextTrack, TimelineElement, TimelineTrack, VideoTrack } from "@/timeline";
import { buildEffectElement, buildElementFromMedia, buildGraphicElement, buildTextElement } from "@/timeline/element-utils";
import { buildEmptyTrack } from "@/timeline/placement";
import { assignLanes } from "@/titles/lanes";
import type { TitleClip } from "@/titles/types";
import { getTransition } from "@/transitions/definitions";
import type { ElementTransition } from "@/transitions/types";
import { generateUUID } from "@/utils/id";
import { type MediaTime, mediaTime, mediaTimeFromSeconds, TICKS_PER_SECOND } from "@/wasm";
import type { EffectStep, FrameMask, Plan, PlanClip, PlanGraphic, PlanTransition } from "./types";

export interface FrameRate {
	numerator: number;
	denominator: number;
}

/** Cuts lie on frames of the project, and what touches in the plan touches here. */
function frameClock({ startTime, fps }: { startTime: MediaTime; fps: FrameRate }): (seconds: number) => MediaTime {
	const frame = (TICKS_PER_SECOND * fps.denominator) / fps.numerator;
	return (seconds) => mediaTime({ ticks: Math.round(startTime + Math.round((seconds * TICKS_PER_SECOND) / frame) * frame) });
}

/** Effects of a pack that isn't installed are left out. */
function buildEffects(steps: readonly EffectStep[]): Effect[] {
	return steps
		.filter(({ type }) => effectsRegistry.has(type))
		.map(({ type, params }) => {
			const effect = buildDefaultEffectInstance({ effectType: type });
			return { ...effect, params: { ...effect.params, ...params } };
		});
}

/** Covers the whole picture. */
const WHOLE_MASK: RectangleMaskParams = { feather: 0, inverted: false, strokeColor: "#ffffff", strokeWidth: 0, strokeAlign: "center", centerX: 0, centerY: 0, width: 1, height: 1, rotation: 0, scale: 1 };

const buildMask = ({ type, params }: FrameMask): Mask => ({ id: generateUUID(), type, params: { ...WHOLE_MASK, ...params } });

function buildTransition(transition: PlanTransition | undefined): ElementTransition | undefined {
	if (!transition || !getTransition(transition.type)) return undefined;
	return { type: transition.type, duration: mediaTimeFromSeconds({ seconds: transition.seconds }), ...(transition.params ? { params: transition.params } : {}) };
}

function buildTransitions({ transitionIn, transitionOut }: Pick<PlanClip, "transitionIn" | "transitionOut">): Pick<TimelineElement, "transitionIn" | "transitionOut"> {
	const arrives = buildTransition(transitionIn);
	const leaves = buildTransition(transitionOut);
	return { ...(arrives ? { transitionIn: arrives } : {}), ...(leaves ? { transitionOut: leaves } : {}) };
}

const withId = (element: CreateTimelineElement): TimelineElement => ({ ...element, id: generateUUID() }) as TimelineElement;

function buildClip({ clip, clock }: { clip: PlanClip; clock: (seconds: number) => MediaTime }): TimelineElement {
	const { media } = clip;
	const startTime = clock(clip.start);
	const planned = mediaTime({ ticks: clock(clip.start + clip.seconds) - startTime });
	const isVideo = media.type === "video" && media.seconds !== undefined;
	const length = isVideo ? mediaTimeFromSeconds({ seconds: media.seconds ?? 0 }) : planned;
	const duration = mediaTime({ ticks: Math.min(planned, length) });
	const base = buildElementFromMedia({ mediaId: media.id, mediaType: media.type, name: media.name, duration: length, startTime });
	const trimStart = isVideo ? Math.max(0, Math.min(length - duration, mediaTimeFromSeconds({ seconds: clip.from }))) : 0;
	return withId({
		...base,
		duration,
		trimStart: mediaTime({ ticks: trimStart }),
		trimEnd: mediaTime({ ticks: isVideo ? Math.max(0, length - duration - trimStart) : 0 }),
		params: { ...base.params, ...clip.params, ...(media.type === "video" && clip.isMuted ? { muted: true } : {}) },
		...(clip.effects.length > 0 ? { effects: buildEffects(clip.effects) } : {}),
		...(clip.mask ? { masks: [buildMask(clip.mask)] } : {}),
		...buildTransitions(clip),
	} as CreateTimelineElement);
}

/** A text or a shape. */
function buildDrawing({ drawing, clock }: { drawing: Omit<PlanGraphic, "lane" | "effects"> & { effects?: readonly EffectStep[] }; clock: (seconds: number) => MediaTime }): TimelineElement {
	const { type, definitionId = "rectangle", name, start, seconds, params, effects = [] } = drawing;
	const startTime = clock(start);
	const duration = mediaTime({ ticks: clock(start + seconds) - startTime });
	const base = type === "text" ? buildTextElement({ raw: { name, params }, startTime }) : buildGraphicElement({ definitionId, name, startTime, params });
	return withId({ ...base, duration, ...(effects.length > 0 ? { effects: buildEffects(effects) } : {}), ...buildTransitions(drawing) } as CreateTimelineElement);
}

function buildSong({ music, startTime, until }: { music: Song; startTime: MediaTime; until: MediaTime }): TimelineElement {
	const length = mediaTimeFromSeconds({ seconds: music.seconds });
	const duration = mediaTime({ ticks: Math.min(length, until - startTime) });
	const base = buildElementFromMedia({ mediaId: music.id, mediaType: "audio", name: music.name, duration: length, startTime });
	return withId({ ...base, duration, trimEnd: mediaTime({ ticks: length - duration }) } as CreateTimelineElement);
}

function drawingTrack({ type }: Pick<PlanGraphic, "type">): TextTrack | GraphicTrack {
	const id = generateUUID();
	return type === "text" ? buildEmptyTrack({ id, type: "text" }) : buildEmptyTrack({ id, type: "graphic" });
}

/** One track per group, filled in order of time. */
function fillTrack<T extends TimelineTrack>({ track, elements }: { track: T; elements: readonly TimelineElement[] }): T {
	return { ...track, elements: [...elements].sort((a, b) => a.startTime - b.startTime) } as T;
}

/**
 * The main track may only be used where it is free. It always starts at zero, so on
 * an empty one the edit has to start there too.
 */
function fitsOnMain({ main, elements }: { main: VideoTrack; elements: readonly TimelineElement[] }): boolean {
	const from = Math.min(...elements.map(({ startTime }) => startTime));
	const until = Math.max(...elements.map(({ startTime, duration }) => startTime + duration));
	if (main.hidden) return false;
	if (main.elements.length === 0) return from === 0;
	const startsLater = main.elements.some(({ startTime }) => startTime <= from);
	return startsLater && main.elements.every((element) => element.startTime >= until || element.startTime + element.duration <= from);
}

/** A song to put under the edit. */
export interface Song {
	id: string;
	name: string;
	seconds: number;
}

export interface BuiltTemplate {
	tracks: SceneTracks;
	elements: Array<{ trackId: string; elementId: string }>;
}

export function buildTemplateTracks({
	plan,
	titleClips,
	music,
	tracks,
	startTime,
	fps,
}: {
	plan: Plan;
	/** The plan's titles, laid out for the canvas, in seconds after the start of the edit. */
	titleClips: readonly TitleClip[];
	music?: Song;
	tracks: SceneTracks;
	startTime: MediaTime;
	fps: FrameRate;
}): BuiltTemplate {
	const clock = frameClock({ startTime, fps });
	const id = generateUUID;
	const lanes = [...new Set(plan.clips.map(({ lane }) => lane))].sort((a, b) => a - b).map((lane) => plan.clips.filter((clip) => clip.lane === lane).map((clip) => buildClip({ clip, clock })));

	const usesMain = lanes.length > 0 && fitsOnMain({ main: tracks.main, elements: lanes[0] });
	const main = usesMain ? fillTrack({ track: tracks.main, elements: [...tracks.main.elements, ...lanes[0]] }) : tracks.main;
	const pictures = (usesMain ? lanes.slice(1) : lanes).map((elements) => fillTrack({ track: buildEmptyTrack({ id: id(), type: "video" }), elements }));

	const over = plan.over
		.filter(({ type }) => effectsRegistry.has(type))
		.map(({ type, params, start, seconds }) => {
			const from = clock(start);
			const element = buildEffectElement({ effectType: type, startTime: from, duration: mediaTime({ ticks: clock(start + seconds) - from }) });
			return fillTrack({ track: buildEmptyTrack({ id: id(), type: "effect" }), elements: [withId({ ...element, params: { ...element.params, ...params } })] });
		});

	const graphicLanes = [...new Set(plan.graphics.map(({ lane }) => lane))].sort((a, b) => a - b).map((lane) => {
		const graphics = plan.graphics.filter((graphic) => graphic.lane === lane);
		return fillTrack({ track: drawingTrack(graphics[0]), elements: graphics.map((drawing) => buildDrawing({ drawing, clock })) });
	});

	const titles = assignLanes({ clips: titleClips }).map(({ type, clips }) =>
		fillTrack({ track: drawingTrack({ type }), elements: clips.map((clip) => buildDrawing({ drawing: { ...clip, seconds: clip.duration }, clock })) }),
	);

	const audio = music ? [fillTrack({ track: buildEmptyTrack({ id: id(), type: "audio" }), elements: [buildSong({ music, startTime, until: clock(plan.seconds) })] })] : [];

	// Tracks are listed from the top down, everything here was made from the bottom up.
	const added: OverlayTrack[] = [...pictures, ...over, ...graphicLanes, ...titles];
	const after: SceneTracks = { main, overlay: [...added.reverse(), ...tracks.overlay], audio: [...tracks.audio, ...audio] };
	const refs = (track: TimelineTrack) => track.elements.map((element) => ({ trackId: track.id, elementId: element.id }));
	return { tracks: after, elements: [...(usesMain ? lanes[0].map((element) => ({ trackId: main.id, elementId: element.id })) : []), ...[...added, ...audio].flatMap(refs)] };
}
