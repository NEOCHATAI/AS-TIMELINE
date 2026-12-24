// Holding one picture of a video clip still.

import { resolveAnimationPathValueAtTime } from "@/animation";
import { parseEffectParamPath } from "@/animation/effect-param-channel";
import { sliceElement } from "@/range/slice";
import { footageLength, getSourceTimeAtClipTime } from "@/retime";
import { MIN_RETIME_RATE } from "@/retime/rate";
import type { ElementRef, RetimeConfig, SceneTracks, TimelineElement, VideoElement } from "@/timeline/types";
import { generateUUID } from "@/utils/id";
import { addMediaTime, type MediaTime, roundMediaTime, subMediaTime, TICKS_PER_SECOND, ZERO_MEDIA_TIME } from "@/wasm";
import type { FrameRate } from "opencut-wasm";
import { endOf, hasFootage, isTouching, mapTracks, withoutMotion } from "./clips";
import { splitLinks } from "./links";
import { defaultsOf } from "./paste-settings";

/** The slowest speed there is stands for a still. The renderer holds such a clip on its first frame. */
export const isStill = (retime: RetimeConfig | undefined): boolean =>
	retime !== undefined && !retime.curve && retime.rate <= MIN_RETIME_RATE && (retime.smooth ?? "off") === "off";

/** Cuts a clip at a moment and holds its picture there. `linked` clips are cut along, so sound stays with its picture. */
export function planFreeze({
	tracks,
	clip,
	linked = [],
	time,
	length,
	fps,
}: {
	tracks: SceneTracks;
	clip: { trackId: string; element: VideoElement };
	linked?: readonly ElementRef[];
	time: MediaTime;
	length: MediaTime;
	fps: FrameRate;
}): { tracks: SceneTracks; still: ElementRef } {
	const { trackId, element } = clip;
	const isAtStart = time <= element.startTime || isTouching(time, element.startTime);
	const isAtEnd = !isAtStart && (time >= endOf(element) || isTouching(time, endOf(element)));
	const at = isAtStart ? element.startTime : isAtEnd ? endOf(element) : time;

	const still = holdPicture({ element, time: subMediaTime({ a: at, b: element.startTime }), length, fps });
	const open = openGap({ tracks, clips: [{ trackId, elementId: element.id }, ...linked], time: at, length });
	const placed = {
		...still,
		startTime: at,
		// The still is now what arrives, or what leaves.
		transitionIn: isAtStart ? element.transitionIn : undefined,
		transitionOut: isAtEnd ? element.transitionOut : undefined,
	};
	return {
		still: { trackId, elementId: still.id },
		tracks: mapTracks({
			tracks: open,
			change: ({ track, elements }) => {
				if (track.id !== trackId) return elements;
				const rest = elements.map((other): TimelineElement => {
					if (other.id !== element.id) return other;
					if (isAtStart) return { ...other, transitionIn: undefined };
					return isAtEnd ? { ...other, transitionOut: undefined } : other;
				});
				return [...rest, placed].toSorted((a, b) => a.startTime - b.startTime);
			},
		}),
	};
}

/**
 * Makes room at a moment on the tracks of these clips. Those of the clips that
 * play through it are cut there, and titles and photos stay on for longer;
 * everything later on their tracks moves along.
 */
function openGap({
	tracks,
	clips,
	time,
	length,
}: {
	tracks: SceneTracks;
	clips: readonly ElementRef[];
	time: MediaTime;
	length: MediaTime;
}): SceneTracks {
	const cutIds = new Set(clips.map(({ elementId }) => elementId));
	const trackIds = new Set(clips.map(({ trackId }) => trackId));
	const pieces = new Set<string>();
	const later = (element: TimelineElement) => ({ ...element, startTime: addMediaTime({ a: element.startTime, b: length }) });
	const open = mapTracks({
		tracks,
		change: ({ track, elements }) => {
			if (!trackIds.has(track.id)) return elements;
			return elements.flatMap((element) => {
				if (element.startTime >= time || isTouching(element.startTime, time)) return [later(element)];
				if (!cutIds.has(element.id) || endOf(element) <= time || isTouching(endOf(element), time)) return [element];
				if (!hasFootage(element)) return [{ ...element, duration: addMediaTime({ a: element.duration, b: length }) }];
				const at = subMediaTime({ a: time, b: element.startTime });
				const id = generateUUID();
				pieces.add(id);
				return [
					withoutMotion({ element: sliceElement({ element, from: ZERO_MEDIA_TIME, to: at }), edge: "out" }),
					withoutMotion({ element: later(sliceElement({ element, from: at, to: element.duration, id })), edge: "in" }),
				];
			});
		},
	});
	return splitLinks({ tracks: open, time: addMediaTime({ a: time, b: length }), pieces });
}

function holdPicture({
	element,
	time,
	length,
	fps,
}: {
	element: VideoElement;
	time: MediaTime;
	length: MediaTime;
	fps: FrameRate;
}): VideoElement {
	const frame = (TICKS_PER_SECOND * fps.denominator) / fps.numerator;
	// At the very end the picture is the last one the clip shows, not the one after it.
	const shownAt = time < element.duration ? time : Math.max(0, element.duration - frame);
	const file = Math.round(footageLength(element));
	const played = element.trimStart + getSourceTimeAtClipTime({ clipTime: shownAt, retime: element.retime });
	const retime: RetimeConfig = { rate: MIN_RETIME_RATE, ...(element.retime?.reverse && { reverse: true }) };
	const span = Math.round(getSourceTimeAtClipTime({ clipTime: length, retime }));
	const trimStart = Math.max(0, Math.min(Math.round(played), file - span));
	const still: VideoElement = {
		...withSettingsAt({ element, time: roundMediaTime({ time: shownAt }) }),
		id: generateUUID(),
		name: "Freeze frame",
		startTime: ZERO_MEDIA_TIME,
		duration: length,
		trimStart: roundMediaTime({ time: trimStart }),
		trimEnd: roundMediaTime({ time: Math.max(0, file - span - trimStart) }),
		retime,
		isSourceAudioEnabled: false,
		linkId: undefined,
	};
	return withoutMotion({ element: withoutMotion({ element: still, edge: "in" }), edge: "out" });
}

/** The clip with its keyframes fixed at what they gave at one moment. */
function withSettingsAt({ element, time }: { element: VideoElement; time: MediaTime }): VideoElement {
	const { animations } = element;
	if (!animations) return element;
	const params = { ...element.params };
	const effects = element.effects?.map((effect) => ({ ...effect, params: { ...effect.params } }));
	const defaults = defaultsOf(element);
	for (const propertyPath of Object.keys(animations)) {
		const target = parseEffectParamPath({ propertyPath });
		const settings = target ? effects?.find(({ id }) => id === target.effectId)?.params : params;
		if (!settings) continue;
		const key = target?.paramKey ?? propertyPath;
		const fallbackValue = settings[key] ?? defaults.get(key) ?? 0;
		settings[key] = resolveAnimationPathValueAtTime({ animations, propertyPath, localTime: time, fallbackValue });
	}
	return { ...element, params, effects, animations: undefined };
}