// How clips on one track start and end: fades, and crossfades where they meet.

import { fadeGain, type FadeCurve } from "./dsp/levels";

/** Clips closer than this count as touching, the same as for transitions. */
const TOUCHING_SECONDS = 0.05;
/** Shorter overlaps than this are cuts, not crossfades. */
const MIN_CROSSFADE_SECONDS = 0.01;

export interface EdgeClip {
	id: string;
	/** Seconds on the timeline. */
	start: number;
	duration: number;
	/** False for stills, muted clips and clips without sound. */
	isAudible: boolean;
	/** Unused recording before and after the clip, in seconds on the timeline. */
	headroom: number;
	tailroom: number;
	fadeIn: number;
	fadeInCurve: FadeCurve;
	fadeOut: number;
	fadeOutCurve: FadeCurve;
	/** Seconds a transition plays over this clip's end while the next one arrives. */
	transitionAfter?: number;
}

/** A gain ramp in seconds from the start of the clip. */
export interface GainRamp {
	direction: "in" | "out";
	start: number;
	end: number;
	curve: FadeCurve;
}

export interface ClipEdges {
	/** Seconds the clip is heard before its start and after its end. */
	head: number;
	tail: number;
	ramps: GainRamp[];
}

export function rampsGain(ramps: readonly GainRamp[], clipTime: number): number {
	let gain = 1;
	for (const { direction, start, end, curve } of ramps) {
		const progress = (clipTime - start) / (end - start);
		gain *= fadeGain({ progress: direction === "in" ? progress : 1 - progress, curve });
	}
	return gain;
}

export function planEdges(clips: readonly EdgeClip[]): Map<string, ClipEdges> {
	const sorted = [...clips].sort((a, b) => a.start - b.start);
	const edges = new Map<string, ClipEdges>(
		sorted.map((clip) => [clip.id, { head: 0, tail: 0, ramps: [] }]),
	);
	const joined = new Set<string>();
	const ramp = (id: string, value: GainRamp) => {
		if (value.end > value.start) edges.get(id)?.ramps.push(value);
	};

	for (let index = 0; index < sorted.length - 1; index++) {
		const before = sorted[index];
		const after = sorted[index + 1];
		const gap = after.start - (before.start + before.duration);
		if (Math.abs(gap) > TOUCHING_SECONDS || !before.isAudible) continue;
		const isFadePair = before.fadeOut > 0 && after.fadeIn > 0;

		if (before.transitionAfter) {
			const tail = Math.min(before.transitionAfter, before.tailroom, after.duration);
			if (tail < MIN_CROSSFADE_SECONDS) continue;
			joined.add(`${before.id}:out`);
			const edge = edges.get(before.id);
			if (edge) edge.tail = tail;
			ramp(before.id, {
				direction: "out",
				start: before.duration,
				end: before.duration + tail,
				curve: "smooth",
			});
			if (!after.isAudible) continue;
			joined.add(`${after.id}:in`);
			ramp(after.id, { direction: "in", start: 0, end: tail, curve: "smooth" });
		} else if (isFadePair && after.isAudible) {
			// Two fades meeting at a cut become one crossfade across it.
			const head = Math.min(before.fadeOut, after.headroom, before.duration);
			const tail = Math.min(after.fadeIn, before.tailroom, after.duration);
			if (head + tail < MIN_CROSSFADE_SECONDS) continue;
			joined.add(`${before.id}:out`);
			joined.add(`${after.id}:in`);
			const beforeEdge = edges.get(before.id);
			const afterEdge = edges.get(after.id);
			if (beforeEdge) beforeEdge.tail = tail;
			if (afterEdge) afterEdge.head = head;
			const cut = after.start - before.start;
			ramp(before.id, {
				direction: "out",
				start: cut - head,
				end: cut + tail,
				curve: before.fadeOutCurve,
			});
			ramp(after.id, { direction: "in", start: -head, end: tail, curve: after.fadeInCurve });
		}
	}

	for (const clip of sorted) {
		const fadeIn = joined.has(`${clip.id}:in`) ? 0 : clip.fadeIn;
		const fadeOut = joined.has(`${clip.id}:out`) ? 0 : clip.fadeOut;
		// Fades longer than the clip share it instead of cutting each other off.
		const squeeze = Math.min(1, clip.duration / Math.max(1e-6, fadeIn + fadeOut));
		ramp(clip.id, { direction: "in", start: 0, end: fadeIn * squeeze, curve: clip.fadeInCurve });
		ramp(clip.id, {
			direction: "out",
			start: clip.duration - fadeOut * squeeze,
			end: clip.duration,
			curve: clip.fadeOutCurve,
		});
	}
	return edges;
}
