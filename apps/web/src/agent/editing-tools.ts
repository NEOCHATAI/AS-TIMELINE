// Agent tools for the trims and clip tools editors use most.

import { closeGaps, copySettings, freezeFrame, labelClips, linkClips, lockTrack, nudgeClips, replaceClip, rollCut, selectAfterPlayhead, slideClip, slipClip, unlinkClips } from "@/editing/actions";
import { withLinked } from "@/editing/links";
import type { SettingsGroup } from "@/editing/paste-settings";
import { core, describeClipById, describeTimeline, findClip, type Handler, handler, requireProject, sceneTracks, toSeconds, toTime } from "./project-access";

const refOf = (elementId: string) => ({ trackId: findClip(elementId).track.id, elementId });
const refsOf = (elementIds: string[]) => elementIds.map(refOf);

interface Trim {
	elementId: string;
	seconds: number;
}

/** Trims stop where footage or neighbours end, so each says how far it got. */
function trim({ elementId, seconds, run }: Trim & { run: typeof slipClip }) {
	requireProject();
	const moved = run({ editor: core(), ...refOf(elementId), delta: toTime(seconds) });
	return { movedBy: toSeconds(moved), clip: describeClipById(elementId) };
}

export const editingHandlers: Record<string, Handler> = {
	slip_clip: handler<Trim>((args) => trim({ ...args, run: slipClip })),
	slide_clip: handler<Trim>((args) => trim({ ...args, run: slideClip })),
	roll_cut: handler<Trim & { edge?: "start" | "end" }>(({ edge = "end", ...args }) => trim({ ...args, run: (on) => rollCut({ ...on, edge }) })),

	copy_clip_settings: handler<{ fromId: string; toIds: string[]; groups?: SettingsGroup[] }>(({ fromId, toIds, groups }) => {
		requireProject();
		const clipsChanged = copySettings({ editor: core(), from: refOf(fromId), targets: refsOf(toIds), groups });
		return { clipsChanged, clips: toIds.map(describeClipById) };
	}),

	freeze_frame: handler<{ elementId?: string; time?: number; seconds?: number }>(({ elementId, time, seconds }) => {
		requireProject();
		const still = freezeFrame({
			editor: core(),
			clip: elementId === undefined ? undefined : refOf(elementId),
			time: time === undefined ? undefined : toTime(time),
			length: seconds === undefined ? undefined : toTime(seconds),
		});
		return { still: describeClipById(still.elementId), timeline: describeTimeline() };
	}),

	replace_clip: handler<{ elementId: string; mediaId: string; from?: number }>(({ elementId, mediaId, from }) => {
		requireProject();
		const { isShorter } = replaceClip({ editor: core(), ...refOf(elementId), mediaId, from: from === undefined ? undefined : toTime(from) });
		return { clip: describeClipById(elementId), note: isShorter ? "The new file is shorter, so the clip is too." : undefined };
	}),

	lock_track: handler<{ trackId: string; locked: boolean }>(({ trackId, locked }) => {
		requireProject();
		return { trackId, locked: lockTrack({ editor: core(), trackId, isLocked: locked }) };
	}),

	link_clips: handler<{ elementIds: string[]; linked?: boolean }>(({ elementIds, linked = true }) => {
		requireProject();
		if (!linked) return { clipsUnlinked: unlinkClips({ editor: core(), clips: refsOf(elementIds) }) };
		return { linked: linkClips({ editor: core(), clips: refsOf(elementIds) }).map(({ elementId }) => elementId) };
	}),

	select_after: handler<{ time?: number; trackId?: string }>(({ time, trackId }) => {
		requireProject();
		const selected = selectAfterPlayhead({ editor: core(), trackId, time: time === undefined ? undefined : toTime(time) });
		return { elementIds: selected.map(({ elementId }) => elementId) };
	}),

	nudge_clips: handler<{ elementIds: string[]; frames: number }>(({ elementIds, frames }) => {
		requireProject();
		// Picture and sound that belong together stay together.
		const clips = withLinked({ tracks: sceneTracks(), refs: refsOf(elementIds) });
		const moved = nudgeClips({ editor: core(), frames, clips });
		return { movedBy: toSeconds(moved), clips: clips.map(({ elementId }) => describeClipById(elementId)) };
	}),

	close_gaps: handler<{ trackId: string }>(({ trackId }) => {
		requireProject();
		return { gapsClosed: closeGaps({ editor: core(), trackId }), timeline: describeTimeline() };
	}),

	label_clips: handler<{ elementIds: string[]; color?: string }>(({ elementIds, color }) => {
		requireProject();
		return { clipsChanged: labelClips({ editor: core(), label: color ?? null, clips: refsOf(elementIds) }) };
	}),
};
