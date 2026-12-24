import { splitAnimationsAtTime } from "@/animation";
import type { ElementAnimations } from "@/animation/types";
import { getSourceSpanAtClipTime, moveRetimeStart } from "@/retime";
import { isRetimableElement, type TimelineElement } from "@/timeline";
import { type MediaTime, roundMediaTime, subMediaTime } from "@/wasm";

/**
 * Part of a clip, still at its place on the timeline. Edges that are new lose
 * the transition and the sound fade that belonged to the old edge.
 */
export function sliceElement<TElement extends TimelineElement>({
	element,
	from,
	to,
	id = element.id,
}: {
	element: TElement;
	/** Measured from the start of the clip. */
	from: MediaTime;
	to: MediaTime;
	id?: string;
}): TElement {
	const { duration, params } = element;
	const startsHere = from === 0;
	const endsHere = to === duration;
	if (startsHere && endsHere) return element;

	// Every cut is rounded once, so the footage of two pieces adds up exactly.
	const retime = isRetimableElement(element) ? element.retime : undefined;
	const footageAt = (clipTime: number) => roundMediaTime({ time: getSourceSpanAtClipTime({ clipTime, retime }) });
	const skipped = footageAt(from);

	let animations: ElementAnimations | undefined = element.animations;
	if (!endsHere) animations = splitAnimationsAtTime({ animations, splitTime: to }).leftAnimations;
	if (!startsHere) animations = splitAnimationsAtTime({ animations, splitTime: from }).rightAnimations;

	return {
		...element,
		id,
		startTime: roundMediaTime({ time: element.startTime + from }),
		duration: subMediaTime({ a: to, b: from }),
		trimStart: roundMediaTime({ time: element.trimStart + skipped }),
		trimEnd: roundMediaTime({ time: element.trimEnd + footageAt(duration) - footageAt(to) }),
		animations,
		...(retime?.curve && { retime: moveRetimeStart({ retime, sourceDelta: skipped }) }),
		...(!startsHere && { transitionIn: undefined }),
		...(!endsHere && { transitionOut: undefined }),
		params: {
			...params,
			...(!startsHere && params["audio.fadeIn"] !== undefined && { "audio.fadeIn": 0 }),
			...(!endsHere && params["audio.fadeOut"] !== undefined && { "audio.fadeOut": 0 }),
		},
	};
}
