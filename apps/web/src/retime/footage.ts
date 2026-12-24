// Where in its file a clip reads. Backwards clips count their footage from the
// end of the file, so this is the one place that turns it around.

import type { RetimeConfig } from "@/timeline/types";
import { getClipTimeAtSourceTime, getSourceTimeAtClipTime } from "./resolve";

export interface Footage {
	duration: number;
	trimStart: number;
	trimEnd: number;
	retime?: RetimeConfig;
}

/** Length of everything the clip was cut from, in ticks. */
export function footageLength({ duration, trimStart, trimEnd, retime }: Footage): number {
	return trimStart + getSourceTimeAtClipTime({ clipTime: duration, retime }) + trimEnd;
}

/** Ticks into the file for ticks of footage played. */
export function toFileTime({ footage, played }: { footage: Footage; played: number }): number {
	return footage.retime?.reverse ? footageLength(footage) - played : played;
}

/** Ticks into the file at a moment of the clip. */
export function getFileTimeAtClipTime({ footage, clipTime }: { footage: Footage; clipTime: number }): number {
	const played = footage.trimStart + getSourceTimeAtClipTime({ clipTime, retime: footage.retime });
	return toFileTime({ footage, played });
}

/** The moment of the clip that shows a moment of the file. Can lie outside the clip. */
export function getClipTimeAtFileTime({ footage, fileTime }: { footage: Footage; fileTime: number }): number {
	const played = toFileTime({ footage, played: fileTime });
	return getClipTimeAtSourceTime({ sourceTime: played - footage.trimStart, retime: footage.retime });
}

/** Turns a clip around while it keeps showing the same stretch of the file. */
export function reverseFootage(footage: Footage): Pick<Footage, "trimStart" | "trimEnd" | "retime"> {
	const { trimStart, trimEnd, retime, duration } = footage;
	const span = getSourceTimeAtClipTime({ clipTime: duration, retime });
	const curve = retime?.curve?.map(({ at, rate }) => ({ at: Math.round(span - at), rate })).reverse();
	const { reverse, ...rest } = retime ?? { rate: 1 };
	const turned = { ...rest, ...(curve && { curve }), ...(!reverse && { reverse: true }) };
	const isPlain = turned.rate === 1 && !curve && reverse && !turned.maintainPitch && !turned.smooth;
	return { trimStart: trimEnd, trimEnd: trimStart, retime: isPlain ? undefined : turned };
}
