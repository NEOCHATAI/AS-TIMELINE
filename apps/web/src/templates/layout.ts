// Turns a design and the person's clips into a finished plan: what is where, from
// when to when. No editor in here, so every case can be tested.

import { placeInCell, shapeOf } from "./fit";
import { pickPart, SHORTEST_SHOT, snapToBeat, usableSeconds } from "./timing";
import { type CanvasSize, type Design, type Frame, type Plan, type PlanClip, type PlanTitle, type Shot, TemplateError, type TemplateMedia } from "./types";

/** More than this isn't a video anyone watches, and would make the editor slow. */
export const MOST_CLIPS = 200;
/** A title needs time to come, be read and go. */
const SHORTEST_TITLE = 0.8;

interface TimedShot {
	shot: Shot;
	start: number;
	seconds: number;
}

const framesOf = (shot: Shot, seconds: number) =>
	shot.frames.flatMap((frame) => {
		const delay = Math.min(frame.delay ?? 0, Math.max(0, seconds - SHORTEST_SHOT));
		return { frame, delay, seconds: Math.min(frame.hold ?? Number.POSITIVE_INFINITY, seconds - delay) };
	});

/** The longest a shot can be before one of its videos runs out. */
function longestShot({ shot, mediaFor }: { shot: Shot; mediaFor: (frame: Frame) => TemplateMedia }): number {
	return Math.min(
		...shot.frames.map((frame) => {
			const { type, seconds } = mediaFor(frame);
			if (type === "image" || !seconds || (frame.hold !== undefined && frame.hold <= usableSeconds(seconds))) return Number.POSITIVE_INFINITY;
			return usableSeconds(seconds) + (frame.delay ?? 0);
		}),
	);
}

function timeShots({ shots, mediaFor, beats }: { shots: readonly Shot[]; mediaFor: (frame: Frame) => TemplateMedia; beats: readonly number[] }): TimedShot[] {
	let start = 0;
	return shots.map((shot) => {
		const end = snapToBeat({ from: start, seconds: shot.seconds, longest: longestShot({ shot, mediaFor }), beats });
		const timed = { shot, start, seconds: end - start };
		start = end;
		return timed;
	});
}

export function layoutDesign({
	design,
	media,
	canvas,
	beats = [],
}: {
	design: Design;
	media: readonly TemplateMedia[];
	canvas: CanvasSize;
	/** Seconds after the edit starts, in order. */
	beats?: readonly number[];
}): Plan {
	if (media.length === 0) throw new TemplateError("Pick at least one photo or video.");
	if (media.length > MOST_CLIPS) throw new TemplateError(`Pick at most ${MOST_CLIPS} photos and videos.`);
	const mediaFor = (frame: Frame) => media[frame.clip % media.length];
	const shots = design.shots({ count: Math.max(media.length, design.fewest), shape: shapeOf(canvas) });
	const timed = timeShots({ shots, mediaFor, beats });
	const last = timed[timed.length - 1];
	const seconds = last.start + last.seconds;

	const uses = new Map<string, number>();
	for (const { frames } of shots) {
		for (const frame of frames) if (!frame.isBackdrop) uses.set(mediaFor(frame).id, (uses.get(mediaFor(frame).id) ?? 0) + 1);
	}
	const used = new Map<string, number>();

	const clips = timed.flatMap(({ shot, start, seconds: length }) => {
		/** Where each video of this shot starts, so a backdrop shows the same moment. */
		const parts = new Map<string, number>();
		const partOf = (source: TemplateMedia, clipSeconds: number, isBackdrop: boolean) => {
			if (source.type === "image" || !source.seconds) return 0;
			const known = parts.get(source.id);
			if (isBackdrop && known !== undefined) return known;
			const use = used.get(source.id) ?? 0;
			if (!isBackdrop) used.set(source.id, use + 1);
			const from = pickPart({ length: source.seconds, seconds: clipSeconds, use, uses: Math.max(use + 1, uses.get(source.id) ?? 1) });
			parts.set(source.id, from);
			return from;
		};
		const timedFrames = framesOf(shot, length).map((entry, lane) => ({ ...entry, lane, source: mediaFor(entry.frame) }));
		// Real pictures first: their backdrops follow them.
		const starts = new Map(
			[...timedFrames].sort((a, b) => Number(a.frame.isBackdrop ?? false) - Number(b.frame.isBackdrop ?? false)).map((entry) => [entry.lane, partOf(entry.source, entry.seconds, entry.frame.isBackdrop ?? false)]),
		);
		return timedFrames.map(({ frame, delay, seconds: clipSeconds, lane, source }): PlanClip => {
			const { params, mask } = placeInCell({ media: source, canvas, frame });
			return {
				media: source,
				lane,
				start: start + delay,
				seconds: clipSeconds,
				from: starts.get(lane) ?? 0,
				params: { ...params, ...frame.look },
				mask,
				effects: [...(design.look ?? []), ...(frame.effects ?? [])],
				transitionIn: frame.transitionIn ?? (lane === 0 ? shot.transition : undefined),
				transitionOut: frame.transitionOut,
				isMuted: !design.keepsSound || (frame.isBackdrop ?? false),
			};
		});
	});

	const titles = timed.flatMap(({ shot, start, seconds: length }) =>
		(shot.titles ?? []).flatMap(({ title, texts = {}, delay = 0, seconds: wanted }): PlanTitle[] => {
			const from = start + delay;
			const titleSeconds = Math.min(wanted ?? length - delay, seconds - from);
			return titleSeconds < SHORTEST_TITLE ? [] : [{ template: title, texts, start: from, seconds: titleSeconds }];
		}),
	);

	return { seconds, clips, titles, graphics: [], over: (design.over ?? []).map((step) => ({ ...step, start: 0, seconds })) };
}
