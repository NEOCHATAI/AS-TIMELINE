import type { FrameRate } from "opencut-wasm";
import type { MediaAsset } from "@/media/types";
import { frameLength } from "@/playback/clock";
import type { TimelineElement } from "@/timeline";
import { toElementDurationTicks } from "@/timeline/creation";
import { buildElementFromMedia } from "@/timeline/element-utils";
import { generateUUID } from "@/utils/id";
import { clampMediaTime, type MediaTime, roundMediaTime, ZERO_MEDIA_TIME } from "@/wasm";

/** Rounding of frame lengths must not cost a frame. */
const FRAME_TOLERANCE = 0.01;

/**
 * A clip of part of a file. Its length is a whole number of project frames, so
 * the clips after it stay on frames too.
 */
export function buildSourceClip({
	asset,
	from,
	to,
	startTime,
	fps,
}: {
	asset: MediaAsset;
	/** Where the part starts in the file; the start when left out. */
	from?: MediaTime;
	/** Where it stops in the file; the end when left out. */
	to?: MediaTime;
	startTime: MediaTime;
	/** Of the project. */
	fps: FrameRate;
}): TimelineElement {
	const { id: mediaId, type: mediaType, name } = asset;
	const total = toElementDurationTicks({ seconds: asset.duration });
	const whole = buildElementFromMedia({ mediaId, mediaType, name, duration: total, startTime });
	const id = generateUUID();
	if (mediaType === "image") return { ...whole, id } as TimelineElement;

	const limits = { min: ZERO_MEDIA_TIME, max: total };
	const trimStart = clampMediaTime({ time: from ?? ZERO_MEDIA_TIME, ...limits });
	const end = clampMediaTime({ time: to ?? total, ...limits });
	const length = end - trimStart;
	if (length <= 0) throw new Error("The marked part is empty. Mark a start and an end inside the file.");
	const frame = frameLength(fps);
	const frames = Math.floor(length / frame + FRAME_TOLERANCE);
	const duration = roundMediaTime({ time: frames > 0 ? Math.min(frames * frame, total - trimStart) : length });
	const trimEnd = roundMediaTime({ time: total - trimStart - duration });
	return { ...whole, id, trimStart, trimEnd, duration } as TimelineElement;
}
