import type { ExpressionScope } from "./scope";

export const LOOP_MODES = ["cycle", "pingpong", "offset", "continue"] as const;
export type LoopMode = (typeof LOOP_MODES)[number];

/** How far apart the two readings are that give the speed at the first or last keyframe. */
const SLOPE_SECONDS = 0.001;

/** Repeats a setting's own keyframes before the first ("in") or after the last ("out"). */
export function loopKeyframes({
	direction,
	mode,
	scope,
}: {
	direction: "in" | "out";
	mode: LoopMode;
	scope: ExpressionScope;
}): number {
	const { time, value, valueAtTime } = scope;
	const range = scope.keyframeRange();
	if (!range || range.last <= range.first) return value;
	const { first, last } = range;
	if (direction === "out" ? time <= last : time >= first) return value;

	const length = last - first;
	if (mode === "continue") {
		const edge = direction === "out" ? last : first;
		const step = Math.min(length, SLOPE_SECONDS) * (direction === "out" ? -1 : 1);
		const slope = (valueAtTime(edge + step) - valueAtTime(edge)) / step;
		return valueAtTime(edge) + slope * (time - edge);
	}

	const turns = Math.floor((time - first) / length);
	const phase = time - first - turns * length;
	if (mode === "pingpong" && turns % 2 !== 0) return valueAtTime(last - phase);
	const looped = valueAtTime(first + phase);
	return mode === "offset" ? looped + turns * (valueAtTime(last) - valueAtTime(first)) : looped;
}
