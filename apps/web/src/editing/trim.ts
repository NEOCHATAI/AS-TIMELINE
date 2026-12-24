// Slip, slide and roll: the trims that leave the length of the timeline alone.
//
// All three work in clip time and in footage as it is played. A backwards clip
// counts its trims from the end of its file, so nothing here needs to turn it
// around, and a speed curve sits on its frames and moves with them.

import {
	getClipTimeAtSourceTime,
	getSourceTimeAtClipTime,
	moveRetimeStart,
} from "@/retime";
import {
	buildResizeMembers,
	clampToFrame,
	computeEdgeResize,
	type GroupResizeResult,
	type GroupResizeUpdate,
	type ResizeEdge,
} from "@/timeline/group-resize";
import type { ElementRef, RetimableElement, SceneTracks } from "@/timeline/types";
import {
	addMediaTime,
	maxMediaTime,
	type MediaTime,
	minMediaTime,
	roundMediaTime,
	subMediaTime,
	ZERO_MEDIA_TIME,
} from "@/wasm";
import type { FrameRate } from "opencut-wasm";
import { edgeOf, endOf, findClips, hasFootage, isTouching, neighboursOf, refOf, touchingAt } from "./clips";

/** The end of one clip and the start of the one it touches. Along with another cut, there can be a gap on one side. */
export interface Cut {
	left?: ElementRef;
	right?: ElementRef;
}

interface PlanArgs {
	tracks: SceneTracks;
	/** On the timeline: positive is later. */
	deltaTime: MediaTime;
	fps: FrameRate;
}

const NOTHING: GroupResizeResult = { deltaTime: ZERO_MEDIA_TIME, updates: [] };

/**
 * Shows a later part of the footage (earlier when negative) in the same clip.
 * It is as if the clip were a window that moves along the film, so what comes in
 * at an edge is exactly what dragging that edge out would have shown.
 */
export function planSlip({ tracks, clips, deltaTime, fps }: PlanArgs & { clips: readonly ElementRef[] }): GroupResizeResult {
	const found = findClips({ tracks, refs: clips }).flatMap(({ track, element }) =>
		hasFootage(element) ? [{ track, element }] : [],
	);
	if (found.length === 0) return NOTHING;

	let min: MediaTime | null = null;
	let max: MediaTime | null = null;
	for (const { element } of found) {
		const room = slipRoom(element);
		min = min === null ? room.min : maxMediaTime({ a: min, b: room.min });
		max = max === null ? room.max : minMediaTime({ a: max, b: room.max });
	}
	const moved = clampToFrame({ deltaTime, min, max, fps });
	return {
		deltaTime: moved,
		updates: found.map(({ track, element }) => ({
			trackId: track.id,
			elementId: element.id,
			patch: slipPatch({ element, deltaTime: moved }),
		})),
	};
}

/** How far a clip can slip before it runs out of footage. */
function slipRoom({ trimStart, trimEnd, duration, retime }: RetimableElement): { min: MediaTime; max: MediaTime } {
	const span = getSourceTimeAtClipTime({ clipTime: duration, retime });
	const first = getClipTimeAtSourceTime({ sourceTime: -trimStart, retime });
	const last = getClipTimeAtSourceTime({ sourceTime: span + trimEnd, retime }) - duration;
	return {
		min: roundMediaTime({ time: Math.min(0, Math.ceil(first)) }),
		max: roundMediaTime({ time: Math.max(0, Math.floor(last)) }),
	};
}

function slipPatch({ element, deltaTime }: { element: RetimableElement; deltaTime: MediaTime }): GroupResizeUpdate["patch"] {
	const { trimStart, trimEnd, startTime, duration, retime } = element;
	// The curve is named also when it is back where it was, or a preview would keep the moved one.
	if (deltaTime === 0) return { trimStart, trimEnd, startTime, duration, ...(retime?.curve && { retime }) };
	const played = (clipTime: number, speed = retime) => getSourceTimeAtClipTime({ clipTime, retime: speed });
	const requested = roundMediaTime({ time: played(deltaTime) });
	const sourceDelta = maxMediaTime({ a: requested, b: subMediaTime({ a: ZERO_MEDIA_TIME, b: trimStart }) });
	const moved = retime?.curve ? moveRetimeStart({ retime, sourceDelta }) : undefined;
	// With one speed the clip shows as much as before. With a curve, another stretch of it does.
	const spanChange = moved ? roundMediaTime({ time: played(duration, moved) - played(duration) }) : ZERO_MEDIA_TIME;
	const left = subMediaTime({ a: subMediaTime({ a: trimEnd, b: sourceDelta }), b: spanChange });
	return {
		trimStart: addMediaTime({ a: trimStart, b: sourceDelta }),
		trimEnd: maxMediaTime({ a: ZERO_MEDIA_TIME, b: left }),
		startTime,
		duration,
		...(moved && { retime: moved }),
	};
}

/**
 * Moves clips while the ones they touch grow and shrink to make room. Where
 * there is a gap instead, the gap does.
 */
export function planSlide({ tracks, clips, deltaTime, fps }: PlanArgs & { clips: readonly ElementRef[] }): GroupResizeResult {
	const found = findClips({ tracks, refs: clips });
	if (found.length === 0) return NOTHING;
	const moving = new Set(found.map(({ element }) => element.id));
	const sides = new Map<string, { ref: ElementRef; side: ResizeEdge["side"] }>();
	let min: MediaTime | null = null;
	let max: MediaTime | null = null;
	const limit = (range: { min?: MediaTime; max?: MediaTime }) => {
		if (range.min !== undefined) min = min === null ? range.min : maxMediaTime({ a: min, b: range.min });
		if (range.max !== undefined) max = max === null ? range.max : minMediaTime({ a: max, b: range.max });
	};
	const pin = () => limit({ min: ZERO_MEDIA_TIME, max: ZERO_MEDIA_TIME });
	const trimNeighbour = (ref: ElementRef, side: ResizeEdge["side"]) => {
		// A clip squeezed between two that slide has nowhere to give.
		if (sides.has(ref.elementId)) pin();
		else sides.set(ref.elementId, { ref, side });
	};

	for (const clip of found) {
		const { track, element } = clip;
		const { before, after } = neighboursOf(clip);
		if (!before) {
			// The main track always starts at the beginning.
			if (track.id === tracks.main.id) pin();
			else limit({ min: subMediaTime({ a: ZERO_MEDIA_TIME, b: element.startTime }) });
		} else if (!moving.has(before.id)) {
			if (isTouching(endOf(before), element.startTime)) trimNeighbour({ trackId: track.id, elementId: before.id }, "right");
			else limit({ min: subMediaTime({ a: endOf(before), b: element.startTime }) });
		}
		if (after && !moving.has(after.id)) {
			if (isTouching(after.startTime, endOf(element))) trimNeighbour({ trackId: track.id, elementId: after.id }, "left");
			else limit({ max: subMediaTime({ a: after.startTime, b: endOf(element) }) });
		}
	}

	const trimmed = computeEdgeResize({
		edges: buildEdges({ tracks, edges: [...sides.values()], moving: clips }),
		deltaTime,
		fps,
		limits: { min, max },
	});
	const moves = found.map(({ track, element }): GroupResizeUpdate => ({
		trackId: track.id,
		elementId: element.id,
		patch: {
			trimStart: element.trimStart,
			trimEnd: element.trimEnd,
			startTime: addMediaTime({ a: element.startTime, b: trimmed.deltaTime }),
			duration: element.duration,
		},
	}));
	return { deltaTime: trimmed.deltaTime, updates: [...trimmed.updates, ...moves] };
}

/** Moves the cut between touching clips: one gets longer by what the other loses. */
export function planRoll({ tracks, cuts, deltaTime, fps }: PlanArgs & { cuts: readonly Cut[] }): GroupResizeResult {
	return computeEdgeResize({ edges: cutEdges({ tracks, cuts }), deltaTime, fps });
}

export function cutEdges({ tracks, cuts }: { tracks: SceneTracks; cuts: readonly Cut[] }): ResizeEdge[] {
	return buildEdges({
		tracks,
		edges: cuts.flatMap(({ left, right }) => [
			...(left ? [{ ref: left, side: "right" as const }] : []),
			...(right ? [{ ref: right, side: "left" as const }] : []),
		]),
		moving: [],
	});
}

/** The cut at one end of a clip, if another clip touches it there. */
export function findCut({ tracks, clip, side }: { tracks: SceneTracks; clip: ElementRef; side: ResizeEdge["side"] }): Cut | null {
	const [found] = findClips({ tracks, refs: [clip] });
	if (!found) return null;
	const other = touchingAt({ ...found, side });
	if (!other) return null;
	const otherRef = refOf({ track: found.track, element: other });
	return side === "left" ? { left: otherRef, right: refOf(found) } : { left: refOf(found), right: otherRef };
}

/**
 * The cut at one end of the first of these clips, and with it the ends of the
 * others that are at the same moment. Empty when the first one touches nothing.
 */
export function findCuts({ tracks, clips, side }: { tracks: SceneTracks; clips: readonly ElementRef[]; side: ResizeEdge["side"] }): Cut[] {
	const [lead, ...others] = findClips({ tracks, refs: clips });
	const cut = lead && findCut({ tracks, clip: refOf(lead), side });
	if (!cut) return [];
	const time = edgeOf({ element: lead.element, side });
	const along = others.flatMap((other): Cut[] => {
		if (!isTouching(edgeOf({ element: other.element, side }), time)) return [];
		const clip = refOf(other);
		return [findCut({ tracks, clip, side }) ?? (side === "left" ? { right: clip } : { left: clip })];
	});
	return [cut, ...along];
}

function buildEdges({
	tracks,
	edges,
	moving,
}: {
	tracks: SceneTracks;
	edges: readonly { ref: ElementRef; side: ResizeEdge["side"] }[];
	/** Also on their way, so not something to stop at. */
	moving: readonly ElementRef[];
}): ResizeEdge[] {
	const members = buildResizeMembers({ tracks, selectedElements: [...edges.map(({ ref }) => ref), ...moving] });
	return edges.flatMap(({ ref, side }) => {
		const member = members.find(({ elementId }) => elementId === ref.elementId);
		return member ? [{ member, side }] : [];
	});
}