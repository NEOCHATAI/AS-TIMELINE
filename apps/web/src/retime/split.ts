import type { RetimeConfig } from "@/timeline/types";
import { shiftCurve } from "./curve";
import { getSourceTimeAtClipTime } from "./resolve";

export function getSourceSpanAtClipTime({
	clipTime,
	retime,
}: {
	clipTime: number;
	retime?: RetimeConfig;
}): number {
	return Math.max(0, getSourceTimeAtClipTime({ clipTime, retime }));
}

/** For a clip that now starts `sourceDelta` ticks later in its footage (earlier when negative). */
export function moveRetimeStart({ retime, sourceDelta }: { retime?: RetimeConfig; sourceDelta: number }): RetimeConfig | undefined {
	if (!retime?.curve || sourceDelta === 0) return retime;
	return { ...retime, curve: shiftCurve({ points: retime.curve, by: sourceDelta }) };
}
