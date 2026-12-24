// Masks that move with something that was followed in the clip. The path is kept
// in the footage's own time and place, so it still fits after cutting, trimming,
// changing the speed, turning the clip around or steadying it.

import { afterSteadying, type Point, type Size, steadyingAt, turn } from "@/follow/place";
import { isStill, simplify, type TimedValue } from "@/follow/simplify";
import { getFileTimeAtClipTime } from "@/retime";
import type { ClipStabilizer, TimelineElement } from "@/timeline";
import type { TargetTrack } from "@/tracking/track-target";
import { TICKS_PER_SECOND } from "@/wasm";
import type { Mask } from "./types";

/** Where the target is in the picture: fractions of it, size against the box that was drawn, degrees. */
export interface TargetPose extends Point {
	scale: number;
	rotation: number;
}

export interface MaskPath {
	/** The path only fits this footage. */
	mediaId: string;
	/** The target in the filmed picture, against seconds into the file. */
	track: Record<keyof TargetPose, TimedValue[]>;
	/** Where the target is when the mask lies as its settings say. */
	rest: TargetPose;
	withSize: boolean;
	withTurn: boolean;
}

/** The footage a clip shows at one moment. */
export interface FilmedMoment {
	mediaId: string;
	fileSeconds: number;
	picture: Size;
	stabilizer?: ClipStabilizer;
}

const TOLERANCES: Record<keyof TargetPose, number> = { x: 0.0004, y: 0.0004, scale: 0.002, rotation: 0.1 };

/** The moment a clip shows at `time` on the timeline. Null for clips that aren't footage. */
export function filmedMoment({
	element,
	mediaAssets,
	time,
}: {
	element: TimelineElement;
	mediaAssets: readonly { id: string; width?: number; height?: number }[];
	time: number;
}): FilmedMoment | null {
	if (element.type !== "video") return null;
	const { mediaId, stabilizer, startTime, duration } = element;
	const asset = mediaAssets.find(({ id }) => id === mediaId);
	const clipTime = Math.min(duration, Math.max(0, time - startTime));
	return {
		mediaId,
		stabilizer,
		fileSeconds: getFileTimeAtClipTime({ footage: element, clipTime }) / TICKS_PER_SECOND,
		picture: { width: asset?.width || 16, height: asset?.height || 9 },
	};
}

function packTrack({ samples }: TargetTrack): MaskPath["track"] {
	const inOrder = [...samples].sort((a, b) => a.time - b.time);
	const pack = (key: keyof TargetPose) => {
		const points = inOrder.map((sample) => ({ time: sample.time, value: sample[key] }));
		const tolerance = TOLERANCES[key];
		return isStill({ points, tolerance }) ? points.slice(0, 1) : simplify({ points, tolerance });
	};
	return { x: pack("x"), y: pack("y"), scale: pack("scale"), rotation: pack("rotation") };
}

/** Straight between the points, still outside them. */
function valueAt({ points, time }: { points: readonly TimedValue[]; time: number }): number {
	let low = 0;
	let high = points.length - 1;
	while (low < high) {
		const middle = (low + high + 1) >> 1;
		if (points[middle].time <= time) low = middle;
		else high = middle - 1;
	}
	const [from, to] = [points[low], points[Math.min(low + 1, points.length - 1)]];
	const share = to.time > from.time ? Math.min(1, Math.max(0, (time - from.time) / (to.time - from.time))) : 0;
	return from.value + (to.value - from.value) * share;
}

function poseAt({ track, moment }: { track: MaskPath["track"]; moment: FilmedMoment }): TargetPose {
	const { fileSeconds: time, picture, stabilizer } = moment;
	const steady = steadyingAt({ stabilizer, fileSeconds: time });
	return {
		...afterSteadying({ at: { x: valueAt({ points: track.x, time }), y: valueAt({ points: track.y, time }) }, picture, steady }),
		scale: valueAt({ points: track.scale, time }) * steady.scale,
		rotation: valueAt({ points: track.rotation, time }) + steady.rotation,
	};
}

/** Ties a mask to a target. It stays where it is at `moment`. */
export function pathForTarget({
	track,
	moment,
	withSize,
	withTurn,
}: {
	track: TargetTrack;
	moment: FilmedMoment;
	withSize: boolean;
	withTurn: boolean;
}): MaskPath {
	const packed = packTrack(track);
	return { mediaId: moment.mediaId, track: packed, rest: poseAt({ track: packed, moment }), withSize, withTurn };
}

/** The target's place at a moment, for a clip that shows the footage it was followed in. */
export function targetPose({ path, moment }: { path: MaskPath; moment: FilmedMoment | null }): TargetPose | null {
	return moment && moment.mediaId === path.mediaId && path.track.x.length > 0 ? poseAt({ track: path.track, moment }) : null;
}

/**
 * The mask with its settings as they are at `moment`, which it lies by from
 * then on. It is the same mask: at any other moment it still lies where it did.
 */
export function maskAt<TMask extends Mask>({ mask, moment }: { mask: TMask; moment: FilmedMoment | null }): TMask {
	const { path } = mask;
	const now = path && targetPose({ path, moment });
	if (!path || !now || !moment) return mask;
	const { rest, withSize, withTurn } = path;
	const { width, height } = moment.picture;
	const growth = withSize ? now.scale / rest.scale : 1;
	const turned = withTurn ? now.rotation - rest.rotation : 0;
	const params: Mask["params"] = mask.params;
	const beside = turn({ x: (0.5 + params.centerX - rest.x) * width, y: (0.5 + params.centerY - rest.y) * height }, turned);
	const size =
		"width" in params ? { width: params.width * growth, height: params.height * growth } : "scale" in params ? { scale: params.scale * growth } : {};
	return {
		...mask,
		path: { ...path, rest: now },
		params: {
			...params,
			...size,
			centerX: now.x + (beside.x * growth) / width - 0.5,
			centerY: now.y + (beside.y * growth) / height - 0.5,
			rotation: (((params.rotation + turned) % 360) + 360) % 360,
		},
	};
}
