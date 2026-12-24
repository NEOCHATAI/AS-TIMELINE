import type { FrameRate } from "opencut-wasm";
import type { TimeRange } from "@/range/marks";
import { type MediaTime, roundFrameTime, roundMediaTime, TICKS_PER_SECOND, ZERO_MEDIA_TIME } from "@/wasm";

export interface Moment {
	/** The frame to show. */
	time: MediaTime;
	/** Set when playback went round to here, which is where the clock starts again. */
	restartsAt?: number;
	hasEnded?: boolean;
}

export function frameLength(fps: FrameRate): MediaTime {
	return roundMediaTime({ time: (TICKS_PER_SECOND * fps.denominator) / fps.numerator });
}

/**
 * Where playback is. It is always worked out from the clock, so a slow picture
 * skips frames instead of falling behind.
 */
export function playedTo({
	from,
	elapsed,
	speed,
	duration,
	loop,
	fps,
}: {
	/** Where the clock was started. */
	from: number;
	/** Seconds since then. */
	elapsed: number;
	/** Negative plays backwards. */
	speed: number;
	duration: MediaTime;
	loop: TimeRange | null;
	fps: FrameRate;
}): Moment {
	const now = from + elapsed * speed * TICKS_PER_SECOND;
	const frameAt = (time: number) => roundFrameTime({ time: roundMediaTime({ time }), fps });
	const frame = frameLength(fps);

	if (loop) {
		const length = loop.end - loop.start;
		const lastFrame = Math.max(loop.start, loop.end - frame) as MediaTime;
		const goRound = (time: number): Moment => ({
			time: Math.min(lastFrame, frameAt(time)) as MediaTime,
			restartsAt: time,
		});
		if (speed > 0) {
			// Started after the marked part: play to the end of the timeline, then go round.
			const end = from < loop.end ? loop.end : duration;
			if (now >= end) return goRound(loop.start + ((now - end) % length));
			return { time: Math.min(end - frame, frameAt(now)) as MediaTime };
		}
		const start = from > loop.start ? loop.start : 0;
		if (now <= start) return goRound(loop.end - ((start - now) % length));
		return { time: Math.min(duration, frameAt(now)) as MediaTime };
	}

	if (speed > 0) {
		const time = frameAt(now);
		return time >= duration ? { time: duration, hasEnded: true } : { time };
	}
	return now <= 0 ? { time: ZERO_MEDIA_TIME, hasEnded: true } : { time: frameAt(now) };
}
