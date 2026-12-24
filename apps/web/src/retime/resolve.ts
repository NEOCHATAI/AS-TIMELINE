// Clip time to footage time and back. Times are ticks unless the name says seconds.

import type { RetimeConfig } from "@/timeline/types";
import { TICKS_PER_SECOND } from "@/wasm";
import { curveClipTime, curveRateAt, curveSourceTime } from "./curve";
import { clampRetimeRate } from "./rate";

const steady = (retime: RetimeConfig | undefined) => clampRetimeRate({ rate: retime?.rate ?? 1 });

export function getSourceTimeAtClipTime({ clipTime, retime }: { clipTime: number; retime?: RetimeConfig }): number {
	return retime?.curve ? curveSourceTime({ points: retime.curve, clip: clipTime }) : clipTime * steady(retime);
}

export function getClipTimeAtSourceTime({ sourceTime, retime }: { sourceTime: number; retime?: RetimeConfig }): number {
	return retime?.curve ? curveClipTime({ points: retime.curve, source: sourceTime }) : sourceTime / steady(retime);
}

/** Speed at a moment of the clip; at its start when no time is given. */
export function getEffectiveRateAt({ clipTime = 0, retime }: { clipTime?: number; retime?: RetimeConfig }): number {
	return retime?.curve ? curveRateAt({ points: retime.curve, clip: clipTime }) : steady(retime);
}

export function getSourceSecondsAtClipSeconds({ clipSeconds, retime }: { clipSeconds: number; retime?: RetimeConfig }): number {
	if (!retime?.curve) return clipSeconds * steady(retime);
	return curveSourceTime({ points: retime.curve, clip: clipSeconds * TICKS_PER_SECOND }) / TICKS_PER_SECOND;
}

export function getEffectiveRateAtSeconds({ clipSeconds, retime }: { clipSeconds: number; retime?: RetimeConfig }): number {
	return getEffectiveRateAt({ clipTime: clipSeconds * TICKS_PER_SECOND, retime });
}

export function getTimelineDurationForSourceSpan({ sourceSpan, retime }: { sourceSpan: number; retime?: RetimeConfig }): number {
	return sourceSpan <= 0 ? 0 : getClipTimeAtSourceTime({ sourceTime: sourceSpan, retime });
}
