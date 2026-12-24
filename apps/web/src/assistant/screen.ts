// What a message is about: the person says "this clip" or "here", and the
// agent has to know which one and where.

import { core, describeMarked, toSeconds } from "@/agent/project-access";
import type { TimelineElement } from "@/timeline";

const MAX_SELECTED = 60;

export function describeSelection() {
	const editor = core();
	const { tracks } = editor.scenes.getActiveScene();
	const all = [...tracks.overlay, tracks.main, ...tracks.audio];
	return editor.selection.getSelectedElements().flatMap(({ trackId, elementId }) => {
		const element = (all.find(({ id }) => id === trackId)?.elements as TimelineElement[] | undefined)?.find(({ id }) => id === elementId);
		if (!element) return [];
		return [
			{
				id: element.id,
				type: element.type,
				name: element.name.slice(0, 80),
				start: toSeconds(element.startTime),
				end: toSeconds(element.startTime + element.duration),
			},
		];
	});
}

export function describeScreen() {
	const editor = core();
	const project = editor.project.getActiveOrNull();
	if (!project || !editor.scenes.getActiveSceneOrNull()) return { project: null };
	const selected = describeSelection();
	return {
		project: { id: project.metadata.id, name: project.metadata.name, duration: toSeconds(editor.timeline.getTotalDuration()) },
		timeline: editor.scenes.getActiveScene().name,
		playhead: toSeconds(editor.playback.getCurrentTime()),
		markedPart: describeMarked(),
		selected: selected.slice(0, MAX_SELECTED),
		...(selected.length > MAX_SELECTED && { alsoSelected: selected.length - MAX_SELECTED }),
	};
}
