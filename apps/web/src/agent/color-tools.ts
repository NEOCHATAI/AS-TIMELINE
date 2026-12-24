// Agent tools that grade by looking at the picture, and the one that turns a
// timeline into another shape.

import { matchColor, type MatchReference } from "@/color-match/actions";
import { autoColor, copyGradeTo, gradeSameSource } from "@/grading/actions";
import { reframeTimeline } from "@/reframe/actions";
import type { ReframeShape } from "@/reframe/shapes";
import { core, describeClipById, describeTimeline, findClip, type Handler, handler, requireProject, toTime } from "./project-access";

const refOf = (elementId: string) => ({ trackId: findClip(elementId).track.id, elementId });

export const colorHandlers: Record<string, Handler> = {
	auto_color: handler<{ elementIds: string[] }>(async ({ elementIds }) => {
		requireProject();
		const results = await autoColor({ editor: core(), clips: elementIds.map(refOf) });
		return { clips: results.map(({ clipId, values, isChanged }) => ({ elementId: clipId, changed: isChanged, settings: values })) };
	}),

	match_color: handler<{ elementIds: string[]; referenceId?: string; referenceMediaId?: string; at?: number; strength?: number }>(
		async ({ elementIds, referenceId, referenceMediaId, at, strength }) => {
			requireProject();
			if ((referenceId === undefined) === (referenceMediaId === undefined)) throw new Error("Pass either referenceId or referenceMediaId.");
			if (referenceId !== undefined) findClip(referenceId);
			const reference: MatchReference =
				referenceMediaId === undefined
					? { kind: "clip", clipId: referenceId as string, time: at === undefined ? undefined : toTime(at) }
					: { kind: "media", mediaId: referenceMediaId, seconds: at };
			const matched = await matchColor({ editor: core(), clips: elementIds.map(refOf), reference, strength });
			return { clips: matched.map(({ clipId }) => describeClipById(clipId)) };
		},
	),

	copy_grade: handler<{ fromId: string; toIds?: string[] }>(({ fromId, toIds }) => {
		requireProject();
		const editor = core();
		const from = refOf(fromId);
		return { clipsChanged: toIds ? copyGradeTo({ editor, from, to: toIds.map(refOf) }) : gradeSameSource({ editor, from }) };
	}),

	reframe_timeline: handler<{ shape: ReframeShape }>(async ({ shape }) => {
		requireProject();
		const { sceneId, name, canvas, pictures, moving, titles, unread } = await reframeTimeline({ editor: core(), shape });
		return {
			timelineId: sceneId,
			name,
			width: canvas.width,
			height: canvas.height,
			clipsFitted: pictures,
			clipsFollowingSomething: moving,
			titlesMoved: titles,
			clipsNotRead: unread.length > 0 ? unread : undefined,
			timeline: describeTimeline(),
		};
	}),
};
