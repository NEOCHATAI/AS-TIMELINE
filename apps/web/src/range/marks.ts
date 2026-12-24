import { clampMediaTime, type MediaTime, minMediaTime, ZERO_MEDIA_TIME } from "@/wasm";

/** The marked part of a timeline. A side that isn't set reaches to the start or the end. */
export interface Marks {
	in?: MediaTime;
	/** Where the part stops; the frame that starts here is no longer in it. */
	out?: MediaTime;
}

declare module "@/project/types" {
	interface TProjectSettings {
		/** The marked part of each timeline, by scene id. */
		marks?: Record<string, Marks>;
	}
}

export interface TimeRange {
	start: MediaTime;
	end: MediaTime;
}

/** An end that would lie before the new start is dropped, and the other way round. */
export function withIn({ marks, time }: { marks: Marks; time: MediaTime }): Marks {
	return marks.out !== undefined && marks.out > time ? { in: time, out: marks.out } : { in: time };
}

export function withOut({ marks, time }: { marks: Marks; time: MediaTime }): Marks {
	return marks.in !== undefined && marks.in < time ? { in: marks.in, out: time } : { out: time };
}

/** The part as it is now. The timeline may have become shorter since it was marked. */
export function markedRange({ marks, duration }: { marks: Marks; duration: MediaTime }): TimeRange | null {
	if (marks.in === undefined && marks.out === undefined) return null;
	const limits = { min: ZERO_MEDIA_TIME, max: duration };
	const start = clampMediaTime({ time: marks.in ?? ZERO_MEDIA_TIME, ...limits });
	const end = clampMediaTime({ time: marks.out ?? duration, ...limits });
	return end > start ? { start, end } : null;
}

/** Moves one end, leaving at least one frame in between. */
export function dragEnd({
	range,
	side,
	time,
	duration,
	frame,
}: {
	range: TimeRange;
	side: "in" | "out";
	time: MediaTime;
	duration: MediaTime;
	/** Length of one frame. */
	frame: MediaTime;
}): TimeRange {
	if (side === "in") {
		const latest = Math.max(0, range.end - frame) as MediaTime;
		return { start: clampMediaTime({ time, min: ZERO_MEDIA_TIME, max: latest }), end: range.end };
	}
	const earliest = minMediaTime({ a: (range.start + frame) as MediaTime, b: duration });
	return { start: range.start, end: clampMediaTime({ time, min: earliest, max: duration }) };
}
