// How the events of a conversation become what is shown.

import type { ChatEntry, ChatEvent, TurnResult, Work, WorkStep } from "./types";

const MAX_ENTRIES = 400;

const trim = (entries: ChatEntry[]) => (entries.length > MAX_ENTRIES ? entries.slice(-MAX_ENTRIES) : entries);

function updateStep(entries: ChatEntry[], id: string, change: Partial<WorkStep>): ChatEntry[] {
	return entries.map((entry) =>
		entry.kind === "work" && entry.steps.some((step) => step.id === id)
			? { ...entry, steps: entry.steps.map((step) => (step.id === id ? { ...step, ...change } : step)) }
			: entry,
	);
}

/** `makeId` names new entries. `changes` is how many undo steps the turn made, for its end. */
export function addEvent({
	entries,
	event,
	makeId,
	changes = 0,
}: {
	entries: ChatEntry[];
	event: ChatEvent;
	makeId: () => string;
	changes?: number;
}): ChatEntry[] {
	switch (event.type) {
		case "taken": {
			const taken = new Set(event.ids);
			return entries.map((entry) => (entry.kind === "person" && taken.has(entry.id) ? { ...entry, isWaiting: false } : entry));
		}
		case "tool": {
			const step: WorkStep = { id: event.id, tool: event.tool, state: "running" };
			const last = entries.at(-1);
			if (last?.kind === "work") return [...entries.slice(0, -1), { ...last, steps: [...last.steps, step] }];
			return trim([...entries, { kind: "work", id: makeId(), steps: [step] } satisfies Work]);
		}
		case "tool-done":
			return updateStep(entries, event.id, { state: event.ok ? "ok" : "failed", error: event.error });
		case "say":
			return trim([...entries, { kind: "agent", id: makeId(), by: event.by, text: event.text }]);
		case "done": {
			if (changes === 0 && event.reason === "finished") return entries;
			const result: TurnResult = { kind: "result", id: makeId(), by: event.by, reason: event.reason, changes, isUndone: false };
			return trim([...entries, result]);
		}
	}
}

/** Short words for what a tool does, past and present. */
const LABELS: Record<string, [done: string, running: string]> = {
	get_status: ["Checked the editor", "Checking the editor"],
	get_workflow: ["Read how it is done", "Reading how it is done"],
	get_timeline: ["Read the timeline", "Reading the timeline"],
	watch_video: ["Watched the edit", "Watching the edit"],
	watch_media: ["Watched a file", "Watching a file"],
	capture_frame: ["Looked at a frame", "Looking at a frame"],
	look_at_app: ["Looked at the window", "Looking at the window"],
	listen: ["Listened", "Listening"],
	transcribe: ["Wrote down the speech", "Writing down the speech"],
	export_video: ["Exported the video", "Exporting the video"],
	export_gif: ["Saved a GIF", "Saving a GIF"],
	save_frame: ["Saved a frame", "Saving a frame"],
	mark_range: ["Marked a part", "Marking a part"],
	cut_range: ["Cut out a part", "Cutting out a part"],
	place_media: ["Added a clip", "Adding a clip"],
	organize_media: ["Sorted the media", "Sorting the media"],
	transcribe_script: ["Wrote the script", "Writing the script"],
	get_script: ["Read the script", "Reading the script"],
	cut_words: ["Cut words", "Cutting words"],
	correct_word: ["Corrected a word", "Correcting a word"],
	find_filler_words: ["Looked for filler words", "Looking for filler words"],
	cut_filler_words: ["Cut the filler words", "Cutting the filler words"],
	list_voices: ["Looked at the voices", "Looking at the voices"],
	read_aloud: ["Read a text aloud", "Reading a text aloud"],
	read_titles_aloud: ["Read the titles aloud", "Reading the titles aloud"],
	slip_clip: ["Slipped a clip", "Slipping a clip"],
	slide_clip: ["Slid a clip", "Sliding a clip"],
	roll_cut: ["Moved a cut", "Moving a cut"],
	copy_clip_settings: ["Copied clip settings", "Copying clip settings"],
	freeze_frame: ["Froze a frame", "Freezing a frame"],
	replace_clip: ["Replaced a clip", "Replacing a clip"],
	lock_track: ["Changed a track's lock", "Changing a track's lock"],
	link_clips: ["Changed which clips are linked", "Changing which clips are linked"],
	select_after: ["Selected clips", "Selecting clips"],
	nudge_clips: ["Moved clips", "Moving clips"],
	close_gaps: ["Closed gaps", "Closing gaps"],
	label_clips: ["Labelled clips", "Labelling clips"],
	set_matte: ["Put a clip inside another", "Putting a clip inside another"],
	put_video_inside_text: ["Put video inside the text", "Putting video inside the text"],
	set_parent: ["Changed what clips move with", "Changing what clips move with"],
	add_controller: ["Tied clips together", "Tying clips together"],
	set_motion_blur: ["Set motion blur", "Setting motion blur"],
	add_mask: ["Added a mask", "Adding a mask"],
	change_mask: ["Changed a mask", "Changing a mask"],
	mask_target: ["Masked what was tracked", "Masking what was tracked"],
	tie_mask: ["Changed what a mask follows", "Changing what a mask follows"],
	auto_color: ["Set the color", "Setting the color"],
	match_color: ["Matched the color", "Matching the color"],
	copy_grade: ["Copied a grade", "Copying a grade"],
	reframe_timeline: ["Made a copy in another shape", "Making a copy in another shape"],
	edit_many: ["Made several edits", "Making several edits"],
	add_clip: ["Added a clip", "Adding a clip"],
	add_text: ["Added text", "Adding text"],
	add_title: ["Added a title", "Adding a title"],
	add_captions: ["Added captions", "Adding captions"],
	update_clip: ["Changed a clip", "Changing a clip"],
	split_clip: ["Split a clip", "Splitting a clip"],
	delete_clips: ["Deleted clips", "Deleting clips"],
	remove_silences: ["Cut the silences", "Cutting the silences"],
	add_effect: ["Added an effect", "Adding an effect"],
	update_effect: ["Changed an effect", "Changing an effect"],
	set_transition: ["Set a transition", "Setting a transition"],
	set_all_transitions: ["Set the transitions", "Setting the transitions"],
	find_effects: ["Looked through the effects", "Looking through the effects"],
	import_media: ["Imported files", "Importing files"],
	cut_out: ["Cut out the background", "Cutting out the background"],
	undo: ["Undid a step", "Undoing a step"],
	redo: ["Redid a step", "Redoing a step"],
};

export function describeTool({ tool, isRunning }: { tool: string; isRunning: boolean }): string {
	const known = LABELS[tool];
	if (known) return known[isRunning ? 1 : 0];
	const words = tool.replaceAll("_", " ");
	return words.charAt(0).toUpperCase() + words.slice(1);
}

export interface StepGroup {
	id: string;
	label: string;
	count: number;
	state: WorkStep["state"];
	error?: string;
}

/** The same thing several times in a row is one line with a number. */
export function groupSteps(steps: readonly WorkStep[]): StepGroup[] {
	const groups: Array<StepGroup & { tool: string }> = [];
	for (const { id, tool, state, error } of steps) {
		const last = groups.at(-1);
		if (last && last.tool === tool && last.state === "ok" && state === "ok") {
			last.count++;
			continue;
		}
		groups.push({ id, tool, label: describeTool({ tool, isRunning: state === "running" }), count: 1, state, error });
	}
	return groups.map(({ tool: _tool, ...group }) => group);
}
