// Turns a track (where something is in the file, per frame) into movement on
// the timeline, and that into keyframes.

import type { ElementAnimations, ScalarAnimationKey } from "@/animation/types";
import { setChannel } from "@/animation/keyframes";
import type { CarriedBy } from "@/compositing/rig";
import { getClipTimeAtFileTime } from "@/retime";
import type { VideoElement } from "@/timeline";
import type { TargetTrack } from "@/tracking/track-target";
import { generateUUID } from "@/utils/id";
import { roundMediaTime, TICKS_PER_SECOND } from "@/wasm";
import { type Placement, placeFootage, type Point, type Size } from "./place";
import { isStill, simplify, type TimedValue } from "./simplify";

/** The target at one moment of the timeline. */
export interface TargetMoment {
	/** Ticks on the timeline. */
	time: number;
	/** Canvas pixels from the canvas's middle. */
	at: Point;
	/** In the clip's own picture, after steadying: fractions of it, size against the drawn box, degrees. */
	picture: Point & { scale: number; rotation: number };
	/** 1 where the box was drawn. */
	scale: number;
	/** Canvas pixels per pixel of footage. */
	zoom: number;
	rotation: number;
}

export interface FollowedClip {
	clip: VideoElement;
	picture: Size;
	canvas: Size;
	track: TargetTrack;
	/** Set when the clip moves with another one. */
	carriedBy?: CarriedBy | null;
}

/** Everything the track knows, in order of the timeline and inside the clip. */
export function targetPath({ clip, picture, canvas, track, carriedBy }: FollowedClip): TargetMoment[] {
	const frame = TICKS_PER_SECOND / 60;
	return track.samples
		.map((sample) => {
			const localTime = roundMediaTime({ time: getClipTimeAtFileTime({ footage: clip, fileTime: sample.time * TICKS_PER_SECOND }) });
			const placement: Placement = placeFootage({ clip, picture, canvas, localTime, fileSeconds: sample.time, by: carriedBy?.(clip.startTime + localTime) });
			return {
				localTime,
				moment: {
					time: clip.startTime + localTime,
					at: placement.toCanvas(sample),
					picture: {
						...placement.toPicture(sample),
						scale: sample.scale * placement.steady.scale,
						rotation: sample.rotation + placement.steady.rotation,
					},
					scale: sample.scale,
					zoom: placement.scale,
					rotation: sample.rotation + placement.rotation,
				},
			};
		})
		.filter(({ localTime }) => localTime >= -frame && localTime <= clip.duration + frame)
		.map(({ moment }) => moment)
		.sort((a, b) => a.time - b.time);
}

/** The path at any moment: straight between the frames, still outside them. */
export function momentAt({ path, time }: { path: readonly TargetMoment[]; time: number }): TargetMoment | null {
	if (path.length === 0) return null;
	let low = 0;
	let high = path.length - 1;
	while (low < high) {
		const middle = (low + high + 1) >> 1;
		if (path[middle].time <= time) low = middle;
		else high = middle - 1;
	}
	const [from, to] = [path[low], path[Math.min(low + 1, path.length - 1)]];
	const share = to.time > from.time ? Math.min(1, Math.max(0, (time - from.time) / (to.time - from.time))) : 0;
	const mix = (a: number, b: number) => a + (b - a) * share;
	return {
		time,
		at: { x: mix(from.at.x, to.at.x), y: mix(from.at.y, to.at.y) },
		picture: {
			x: mix(from.picture.x, to.picture.x),
			y: mix(from.picture.y, to.picture.y),
			scale: mix(from.picture.scale, to.picture.scale),
			rotation: mix(from.picture.rotation, to.picture.rotation),
		},
		scale: mix(from.scale, to.scale),
		zoom: mix(from.zoom, to.zoom),
		rotation: mix(from.rotation, to.rotation),
	};
}

export interface BakedSetting {
	propertyPath: string;
	/** Values against ticks since the element's start. */
	points: TimedValue[];
	/** How far the keyframes may be off. */
	tolerance: number;
}

/** Writes movement as keyframes, replacing what was on those settings. A still setting comes back as a plain value. */
export function bakeSettings({
	animations,
	settings,
}: {
	animations: ElementAnimations | undefined;
	settings: readonly BakedSetting[];
}): { animations: ElementAnimations | undefined; still: Record<string, number> } {
	const still: Record<string, number> = {};
	let next = animations;
	for (const { propertyPath, points, tolerance } of settings) {
		if (points.length === 0) continue;
		const isFlat = isStill({ points, tolerance });
		if (isFlat) still[propertyPath] = points[0].value;
		const keys = isFlat ? [] : simplify({ points, tolerance }).map(toKey);
		next = setChannel({ animations: next, propertyPath, channel: keys.length > 0 ? { keys } : undefined });
	}
	return { animations: next, still };
}

const toKey = ({ time, value }: TimedValue): ScalarAnimationKey => ({
	id: generateUUID(),
	time: roundMediaTime({ time }),
	value,
	segmentToNext: "linear",
	tangentMode: "flat",
});
