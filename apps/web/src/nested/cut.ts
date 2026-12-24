import { splitAnimationsAtTime } from "@/animation";
import { getSourceSpanAtClipTime, moveRetimeStart } from "@/retime";
import { isRetimableElement, type TimelineElement } from "@/timeline";
import { addMediaTime, maxMediaTime, type MediaTime, minMediaTime, roundMediaTime, subMediaTime } from "@/wasm";

/** The part of a clip between two times of its timeline; null when none of it is there. */
export function cutToRange<TElement extends TimelineElement>({ element, from, to }: { element: TElement; from: MediaTime; to: MediaTime }): TElement | null {
	const end = addMediaTime({ a: element.startTime, b: element.duration });
	const startTime = maxMediaTime({ a: element.startTime, b: from });
	const duration = subMediaTime({ a: minMediaTime({ a: end, b: to }), b: startTime });
	if (duration <= 0) return null;
	if (duration === element.duration) return element;
	const retime = isRetimableElement(element) ? element.retime : undefined;
	const footageUntil = (clipTime: MediaTime) => roundMediaTime({ time: getSourceSpanAtClipTime({ clipTime, retime }) });
	const head = subMediaTime({ a: startTime, b: element.startTime });
	const before = footageUntil(head);
	const inside = subMediaTime({ a: footageUntil(addMediaTime({ a: head, b: duration })), b: before });
	const after = subMediaTime({ a: footageUntil(element.duration), b: addMediaTime({ a: before, b: inside }) });
	let { animations } = element;
	if (head > 0) animations = splitAnimationsAtTime({ animations, splitTime: head, shouldIncludeSplitBoundary: true }).rightAnimations;
	if (head + duration < element.duration) animations = splitAnimationsAtTime({ animations, splitTime: duration, shouldIncludeSplitBoundary: true }).leftAnimations;
	return {
		...element,
		startTime,
		duration,
		trimStart: addMediaTime({ a: element.trimStart, b: before }),
		trimEnd: addMediaTime({ a: element.trimEnd, b: after }),
		animations,
		...(retime ? { retime: moveRetimeStart({ retime, sourceDelta: before }) } : {}),
		...(head > 0 ? { transitionIn: undefined } : {}),
		...(startTime + duration < end ? { transitionOut: undefined } : {}),
	};
}
