import type { ClipPlan, MixPlan } from "@/audio-fx/engine/plan";

/**
 * The same mix, played faster. Its seconds are seconds of listening, so the
 * playhead has to be divided by the speed too. Voices keep their pitch.
 */
export function planAtSpeed({ plan, speed }: { plan: MixPlan; speed: number }): MixPlan {
	if (speed === 1) return plan;
	return { ...plan, clips: plan.clips.map((clip) => clipAtSpeed({ clip, speed })) };
}

function clipAtSpeed({ clip, speed }: { clip: ClipPlan; speed: number }): ClipPlan {
	const { timing, sound } = clip;
	return {
		...clip,
		key: `${speed}x:${clip.key}`,
		timing: {
			start: timing.start / speed,
			end: timing.end / speed,
			clipStart: timing.clipStart / speed,
			sourceTimeAt: (clipTime) => timing.sourceTimeAt(clipTime * speed),
			pitchRatio: timing.pitchRatio ?? steadyRate(clip),
		},
		sound: {
			...sound,
			fxAt: (clipTime) => sound.fxAt(clipTime * speed),
			gainAt: (clipTime) => sound.gainAt(clipTime * speed),
		},
	};
}

/** Speed of the footage in the clip, or null when it changes along the way. */
function steadyRate({ timing: { start, end, clipStart, sourceTimeAt } }: ClipPlan): number | null {
	const from = start - clipStart;
	const length = end - start;
	if (length <= 0) return null;
	const rateOver = (part: number) => (sourceTimeAt(from + length * part) - sourceTimeAt(from)) / (length * part);
	const rate = rateOver(1);
	return [0.13, 0.31, 0.5, 0.67, 0.84].every((part) => Math.abs(rateOver(part) - rate) < 1e-6 * rate) ? rate : null;
}
