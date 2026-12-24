import { splitAnimationsAtTime } from "@/animation";
import { splitLinks } from "@/editing/links";
import { getSourceSpanAtClipTime, moveRetimeStart } from "@/retime";
import type { SceneTracks, TimelineElement, TimelineTrack } from "@/timeline";
import { isRetimableElement } from "@/timeline";
import { hasMediaId } from "@/timeline/element-utils";
import { generateUUID } from "@/utils/id";
import { type MediaTime, roundMediaTime } from "@/wasm";
import { keptRanges, normalizeRanges, shiftClips, type TickRange } from "./cut-ranges";

/** Joins the room sound on both sides of a cut instead of letting it click. */
const JOIN_SECONDS = 0.04;

const ticks = (time: number) => roundMediaTime({ time });

/** A video clip and the audio taken from it, still lying exactly on top of each other. */
export function areLinked(a: TimelineElement, b: TimelineElement): boolean {
	return (
		hasMediaId(a) &&
		hasMediaId(b) &&
		a.mediaId === b.mediaId &&
		a.startTime === b.startTime &&
		a.trimStart === b.trimStart &&
		a.duration === b.duration
	);
}

/**
 * Takes ranges out of clips and closes the gaps. A cut on the main track moves
 * everything after it along; a cut elsewhere only moves its own track.
 */
export function applyCuts({
	tracks,
	cuts,
}: {
	tracks: SceneTracks;
	/** Timeline ticks to remove, by clip id. */
	cuts: ReadonlyMap<string, readonly TickRange[]>;
}): SceneTracks {
	const cutsOn = (track: TimelineTrack) =>
		normalizeRanges(track.locked ? [] : track.elements.flatMap((element) => cuts.get(element.id) ?? []));
	const mainCuts = cutsOn(tracks.main);
	/** The clips that are new, by where they start now. */
	const added = new Map<MediaTime, Set<string>>();

	const apply = <TTrack extends TimelineTrack>(track: TTrack): TTrack => {
		if (track.locked) return track;
		const ripple = mainCuts.length > 0 ? mainCuts : cutsOn(track);
		if (ripple.length === 0) return track;
		const pieces = (track.elements as TimelineElement[]).flatMap((element) =>
			cutElement({ element, cuts: cuts.get(element.id) ?? [] }),
		);
		const starts = shiftClips(
			pieces.map(({ id, startTime, duration }) => ({ id, start: startTime, duration })),
			ripple,
		);
		const before = new Set(track.elements.map(({ id }) => id));
		const elements = pieces.map((element) => {
			const startTime = ticks(starts.get(element.id) ?? element.startTime);
			if (!before.has(element.id)) added.set(startTime, (added.get(startTime) ?? new Set()).add(element.id));
			return { ...element, startTime };
		});
		return { ...track, elements };
	};

	const cut: SceneTracks = {
		overlay: tracks.overlay.map(apply),
		main: apply(tracks.main),
		audio: tracks.audio.map(apply),
	};
	// Each piece goes on with its own sound, not with that of the whole clip.
	const inOrder = [...added].toSorted(([a], [b]) => a - b);
	return inOrder.reduce((result, [time, pieces]) => splitLinks({ tracks: result, time, pieces }), cut);
}

function cutElement({
	element,
	cuts,
}: {
	element: TimelineElement;
	cuts: readonly TickRange[];
}): TimelineElement[] {
	const { startTime, duration, id } = element;
	const kept = keptRanges({ start: startTime, end: startTime + duration }, cuts);
	return kept.map((range, index) =>
		sliceElement({
			element,
			from: ticks(range.start - startTime),
			to: ticks(range.end - startTime),
			id: index === 0 ? id : generateUUID(),
		}),
	);
}

/** Part of a clip, still at its old place on the timeline. */
function sliceElement({
	element,
	from,
	to,
	id,
}: {
	element: TimelineElement;
	/** Ticks from the start of the clip. */
	from: MediaTime;
	to: MediaTime;
	id: string;
}): TimelineElement {
	const { duration } = element;
	const startsHere = from === 0;
	const endsHere = to === duration;
	if (startsHere && endsHere) return element;
	const retime = isRetimableElement(element) ? element.retime : undefined;
	const span = (clipTime: number) => Math.round(getSourceSpanAtClipTime({ clipTime, retime }));
	const { leftAnimations } = splitAnimationsAtTime({
		animations: element.animations,
		splitTime: to,
	});
	const animations = startsHere
		? endsHere
			? element.animations
			: leftAnimations
		: splitAnimationsAtTime({
				animations: endsHere ? element.animations : leftAnimations,
				splitTime: from,
			}).rightAnimations;
	return {
		...element,
		id,
		startTime: ticks(element.startTime + from),
		duration: ticks(to - from),
		trimStart: ticks(element.trimStart + span(from)),
		trimEnd: ticks(element.trimEnd + span(duration) - span(to)),
		animations,
		...(retime?.curve && { retime: moveRetimeStart({ retime, sourceDelta: span(from) }) }),
		transitionIn: startsHere ? element.transitionIn : undefined,
		transitionOut: endsHere ? element.transitionOut : undefined,
		params: {
			...element.params,
			...(startsHere ? {} : { "audio.fadeIn": JOIN_SECONDS }),
			...(endsHere ? {} : { "audio.fadeOut": JOIN_SECONDS }),
		},
	} as TimelineElement;
}
