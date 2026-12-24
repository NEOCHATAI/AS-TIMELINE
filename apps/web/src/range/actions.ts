import { BatchCommand } from "@/commands";
import { UpdateProjectSettingsCommand } from "@/commands/project";
import type { EditorCore } from "@/core";
import type { SceneTracks } from "@/timeline";
import { type MediaTime, minMediaTime, roundFrameTime, ZERO_MEDIA_TIME } from "@/wasm";
import { ChangeTimelineCommand } from "./command";
import { cutBookmarks, cutRange } from "./cut-range";
import { type Marks, type TimeRange, withIn, withOut } from "./marks";
import { getMarkedRange, getMarks, NO_MARKS } from "./read";

export { getMarkedRange, getMarks };

/** Marks where the part starts: at the playhead, or at `time`. */
export function markIn({ editor, time }: { editor: EditorCore; time?: MediaTime }): void {
	requireClips({ editor });
	const lastFrame = editor.timeline.getLastFrameTime();
	const at = minMediaTime({ a: onFrame({ editor, time: time ?? editor.playback.getCurrentTime() }), b: lastFrame });
	saveMarks({ editor, marks: withIn({ marks: getMarks({ editor }), time: at }) });
}

/** Marks where the part ends: at the playhead, or at `time`. */
export function markOut({ editor, time }: { editor: EditorCore; time?: MediaTime }): void {
	requireClips({ editor });
	const at = onFrame({ editor, time: time ?? editor.playback.getCurrentTime() });
	if (at <= 0) throw new Error("Move the playhead to where the part should end first.");
	// The playhead goes no further than the last frame, which people mean to keep.
	const end = at >= editor.timeline.getLastFrameTime() ? editor.timeline.getTotalDuration() : at;
	saveMarks({ editor, marks: withOut({ marks: getMarks({ editor }), time: end }) });
}

/** Marks a part by its two ends. */
export function markRange({ editor, start, end }: { editor: EditorCore } & TimeRange): void {
	requireClips({ editor });
	const duration = editor.timeline.getTotalDuration();
	const from = onFrame({ editor, time: start });
	const to = end >= duration ? duration : onFrame({ editor, time: end });
	if (from < 0 || from >= duration) throw new Error("The part has to start inside the timeline.");
	if (to <= from) throw new Error("The part has to end after it starts.");
	saveMarks({ editor, marks: { in: from, out: to } });
}

export function clearMarks({ editor }: { editor: EditorCore }): void {
	saveMarks({ editor, marks: NO_MARKS });
}

/** Deletes the marked part on all tracks and leaves the gap. */
export function liftMarked({ editor }: { editor: EditorCore }): void {
	takeOut({ editor, closeGap: false });
}

/** Deletes the marked part on all tracks and closes the gap. */
export function extractMarked({ editor }: { editor: EditorCore }): void {
	takeOut({ editor, closeGap: true });
}

function takeOut({ editor, closeGap }: { editor: EditorCore; closeGap: boolean }): void {
	const range = getMarkedRange({ editor });
	if (!range) throw new Error("Mark a part of the timeline first, with I for the start and O for the end.");
	cutPart({ editor, range, closeGap });
}

/** Deletes a part on all tracks. The marks go with it, as they would point at something else afterwards. */
export function cutPart({ editor, range, closeGap }: { editor: EditorCore; range: TimeRange; closeGap: boolean }): void {
	const { tracks, bookmarks } = editor.scenes.getActiveScene();
	const after = {
		tracks: cutRange({ tracks, range, closeGap }),
		bookmarks: closeGap ? cutBookmarks({ bookmarks, range }) : bookmarks,
	};
	if (isSame(tracks, after.tracks)) throw new Error("There are no clips to delete in that part.");
	const kept = elementIds(after.tracks);
	const selected = editor.selection.getSelectedElements().filter(({ elementId }) => kept.has(elementId));
	editor.playback.pause();
	editor.command.execute({
		command: new BatchCommand([
			new ChangeTimelineCommand({ before: { tracks, bookmarks }, after, selected }),
			new UpdateProjectSettingsCommand({ marks: marksWith({ editor, marks: NO_MARKS }) }),
		]),
		// The gap is closed here already, or meant to stay.
		ripple: false,
	});
	editor.playback.seek({ time: range.start });
}

function saveMarks({ editor, marks }: { editor: EditorCore; marks: Marks }): void {
	const current = getMarks({ editor });
	if (current.in === marks.in && current.out === marks.out) return;
	editor.command.execute({
		command: new UpdateProjectSettingsCommand({ marks: marksWith({ editor, marks }) }),
		ripple: false,
	});
}

function marksWith({ editor, marks }: { editor: EditorCore; marks: Marks }): Record<string, Marks> {
	const { [editor.scenes.getActiveScene().id]: _, ...others } = editor.project.getActive().settings.marks ?? {};
	const isEmpty = marks.in === undefined && marks.out === undefined;
	return isEmpty ? others : { ...others, [editor.scenes.getActiveScene().id]: marks };
}

function requireClips({ editor }: { editor: EditorCore }): void {
	if (editor.timeline.getTotalDuration() <= ZERO_MEDIA_TIME) throw new Error("Add something to the timeline first.");
}

function onFrame({ editor, time }: { editor: EditorCore; time: MediaTime }): MediaTime {
	return roundFrameTime({ time, fps: editor.project.getActive().settings.fps });
}

const allTracks = ({ overlay, main, audio }: SceneTracks) => [...overlay, main, ...audio];

function isSame(a: SceneTracks, b: SceneTracks): boolean {
	const others = allTracks(b);
	return allTracks(a).every((track, index) => track === others[index]);
}

function elementIds(tracks: SceneTracks): Set<string> {
	return new Set(allTracks(tracks).flatMap(({ elements }) => elements.map(({ id }) => id)));
}
