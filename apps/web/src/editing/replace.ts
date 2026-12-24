// Putting another file in a clip.

import { clampAnimationsToDuration } from "@/animation";
import type { MediaAsset } from "@/media/types";
import { footageLength, getSourceTimeAtClipTime, getTimelineDurationForSourceSpan } from "@/retime";
import { isRetimableElement } from "@/timeline/element-utils";
import type { AudioElement, ImageElement, TimelineElement, VideoElement } from "@/timeline/types";
import { type MediaTime, mediaTime, TICKS_PER_SECOND, ZERO_MEDIA_TIME } from "@/wasm";
import type { FrameRate } from "opencut-wasm";

type MediaClip = VideoElement | ImageElement | AudioElement;

/** What was measured on, or read from, the old file. */
const OF_THE_FILE = new Set(["stabilizer", "cutout", "angle", "buffer", "sourceType", "sourceUrl", "sourceDuration", "isSourceAudioEnabled", "retime"]);

/** Files this close in length (ticks) are taken for two versions of the same shot. */
const SAME_LENGTH = TICKS_PER_SECOND / 10;

export const isMediaClip = (element: TimelineElement): element is MediaClip =>
	element.type === "video" || element.type === "image" || element.type === "audio";

/** Whether a file has what the clip shows or plays. */
export function fitsClip({ element, asset }: { element: TimelineElement; asset: MediaAsset }): boolean {
	if (element.type === "audio") return !asset.nested && (asset.type === "audio" || (asset.type === "video" && asset.hasAudio !== false));
	return isMediaClip(element) && (asset.type === "video" || asset.type === "image");
}

/**
 * The clip with another file in it, at the same place with the same look and
 * speed. It gets shorter only when the file doesn't last long enough.
 */
export function withMedia({
	element,
	asset,
	from,
	fps,
}: {
	element: MediaClip;
	asset: MediaAsset;
	/** Ticks into the file where the clip should start. */
	from?: MediaTime;
	fps: FrameRate;
}): MediaClip {
	const kept = Object.fromEntries(Object.entries(element).filter(([field]) => !OF_THE_FILE.has(field))) as MediaClip;
	const shared = { ...kept, mediaId: asset.id, name: asset.name };
	if (asset.type === "image") {
		return { ...shared, type: "image", trimStart: ZERO_MEDIA_TIME, trimEnd: ZERO_MEDIA_TIME } as ImageElement;
	}

	const retime = isRetimableElement(element) ? element.retime : undefined;
	const file = Math.round((asset.duration ?? 0) * TICKS_PER_SECOND);
	const needed = Math.round(getSourceTimeAtClipTime({ clipTime: element.duration, retime }));
	const isSameShot = isRetimableElement(element) && Math.abs(footageLength(element) - file) <= SAME_LENGTH;
	const wanted = from === undefined && isSameShot ? element.trimStart : retime?.reverse ? file - (from ?? 0) - needed : (from ?? 0);
	const trimStart = Math.max(0, Math.min(wanted, file - needed));

	let { duration } = element;
	let shown = needed;
	if (trimStart + needed > file) {
		const frame = (TICKS_PER_SECOND * fps.denominator) / fps.numerator;
		const longest = getTimelineDurationForSourceSpan({ sourceSpan: file, retime });
		duration = mediaTime({ ticks: Math.round(Math.max(1, Math.floor(longest / frame + 0.001)) * frame) });
		shown = Math.min(file, Math.round(getSourceTimeAtClipTime({ clipTime: duration, retime })));
	}
	const played = {
		...shared,
		duration,
		trimStart: mediaTime({ ticks: trimStart }),
		trimEnd: mediaTime({ ticks: file - trimStart - shown }),
		sourceDuration: mediaTime({ ticks: file }),
		animations: duration < element.duration ? clampAnimationsToDuration({ animations: element.animations, duration }) : element.animations,
		...(retime && { retime }),
	};
	if (element.type === "audio") return { ...played, type: "audio", sourceType: "upload" } as AudioElement;
	// Sound that was taken off the clip, or frozen away, doesn't come back with the new file.
	const isSourceAudioEnabled = element.type === "image" || element.isSourceAudioEnabled !== false;
	return { ...played, type: "video", isSourceAudioEnabled } as VideoElement;
}