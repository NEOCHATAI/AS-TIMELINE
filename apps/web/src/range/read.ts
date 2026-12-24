import type { EditorCore } from "@/core";
import { type Marks, markedRange, type TimeRange } from "./marks";

export const NO_MARKS: Marks = {};

export function getMarks({ editor }: { editor: EditorCore }): Marks {
	const sceneId = editor.scenes.getActiveSceneOrNull()?.id;
	return (sceneId && editor.project.getActiveOrNull()?.settings.marks?.[sceneId]) || NO_MARKS;
}

/** The marked part of the timeline on screen, or null when nothing is marked. */
export function getMarkedRange({ editor }: { editor: EditorCore }): TimeRange | null {
	const marks = getMarks({ editor });
	return marks === NO_MARKS ? null : markedRange({ marks, duration: editor.timeline.getTotalDuration() });
}
