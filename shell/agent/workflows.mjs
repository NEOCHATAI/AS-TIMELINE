// How an experienced editor does the common jobs with the tools of this app.
// Agents that know MCP prompts show these as commands (in Claude Code:
// /mcp__as-timeline__rough-cut); the others read them with get_workflow. Tool
// names stand in `backticks`, and a test checks that they exist.

const CHECK = "Check your work before you say it is done: `watch_video` over what you changed and around every cut, and `listen` where sound was cut. Fix what looks or sounds wrong, then look again.";
const REPORT = "At the end say in a few sentences what you did, and what you were unsure about, with times. The person can undo all of it.";

export const workflows = [
	{
		name: "rough-cut",
		title: "First cut from raw footage",
		description: "Turn a folder of raw clips into a first edit that has a beginning, a middle and an end.",
		steps: [
			"`get_status`, then `get_timeline`. Work in the open project, or `create_project` in the format the person wants (1080x1920 for phones, 1920x1080 otherwise).",
			"`import_media` for all files, then `watch_media` for each one. Note the good moments with their times, and what is unusable (shaky, out of focus, someone starting over). For footage where people talk, the words decide: put it on the timeline and use `transcribe_script`.",
			"Plan before you cut: a strong first three seconds, one idea after another, no shot longer than it is interesting. Write the plan as a list of file, from, to.",
			"Build it with `place_media` in append mode, from and to around the good moments, all in one `edit_many`. Keep the sound of people talking whole sentences long.",
			"Tighten: `roll_cut` moves a cut without moving the rest, `slip_clip` shows a better moment of the same shot. Cut on movement. Use plain cuts; a transition only where time or place changes.",
			CHECK,
			"Only then add music, titles or colour, and only if the person wants them.",
			REPORT,
		],
	},
	{
		name: "clean-speech",
		title: "Clean up someone talking",
		description: "Cut filler words, long pauses, repeats and false starts, and make the voice clear and even.",
		steps: [
			"`keep_version`, so the person can get back to how it was.",
			"`transcribe_script` in the language that is spoken, then read it with `get_script` from start to end.",
			"`find_filler_words`, then `cut_filler_words`. Leave a filler that is needed for the meaning or the rhythm.",
			"Find sentences that are said twice, false starts and asides. Keep the best take, usually the last complete one, and take the others out with `cut_words`. Never change what someone means, and never join halves of two sentences into a new statement.",
			"`remove_silences` for long pauses. Leave a short breath between sentences, or it sounds rushed.",
			"Sound: `set_voice` with a preset that fits, then `normalize_audio`. If there is music, `duck_music`.",
			"Jumps in the picture at cuts: hide them with other footage on top, or change the size of every second piece by about 10% with `update_clip`.",
			CHECK,
			REPORT,
		],
	},
	{
		name: "highlights",
		title: "Best moments of a long video",
		description: "Find the strongest moments of a long recording and make short clips of them.",
		steps: [
			"`get_timeline`. Put the recording on the timeline if it isn't there.",
			"`transcribe_script`, then read all of it with `get_script`. For recordings without speech use `watch_media` in stretches, and `listen` for peaks.",
			"Pick moments that make sense without the rest: a question and its answer, a surprise, a clear opinion, a joke with its punch line. Each begins with a sentence that makes one want to go on and ends when the point is made. 20 to 60 seconds.",
			"Tell the person which moments you picked, with times and why, before you cut. If they are there, let them choose.",
			"For each moment make a project of its own: `create_project`, `import_media`, `place_media` with from and to.",
			"Tighten each one like the clean-speech workflow, and give it captions with `add_captions` or `style_captions`.",
			CHECK,
			"`export_video` for each, with a name that says what it is about.",
			REPORT,
		],
	},
	{
		name: "music-edit",
		title: "Cut to the music",
		description: "An edit that follows a song: cuts on the beat, the best shots on the biggest moments.",
		steps: [
			"Put the song on an audio track at 0 with `add_clip`, then `mark_beats`. `listen` shows where it gets loud, quiet, or changes.",
			"Decide where the edit starts and ends in the song, 15 to 60 seconds, with a clear end and not a fade in the middle of a line.",
			"`watch_media` for every clip and note its strongest second. Movement, faces and light beat wide shots.",
			"Longer shots in calm parts, short ones where it is loud. Don't cut on every beat all the time: change the pattern, and leave the best shot longer than the others.",
			"Place the shots with `place_media` in overwrite mode so that every cut lies on a marker, in one `edit_many`. `slip_clip` puts the action of a shot on the beat without moving the cut.",
			"Speed with `update_clip`, a `freeze_frame` or an effect with `add_effect` on the few big moments only.",
			"Turn down the sound of the clips, or keep the few sounds that make the picture stronger.",
			CHECK,
			REPORT,
		],
	},
	{
		name: "captions",
		title: "Captions that are right",
		description: "Captions from speech in a style that fits, checked word by word.",
		steps: [
			"`transcribe` the timeline in the language that is spoken, or use `get_script` if there is a script already.",
			"Correct names, brands and technical words. If you aren't sure how something is written, ask.",
			"`list_styles` shows the caption styles. Pick one that is easy to read on this footage; two lines at most, and away from where phone apps put their buttons.",
			"`add_captions`, then look at several moments with `watch_video`: is it readable on bright and dark pictures, does it cover a face, does it come with the words?",
			REPORT,
		],
	},
	{
		name: "match-colors",
		title: "Make all shots look like one film",
		description: "Even out colour and light between shots, then give the whole edit one look.",
		steps: [
			"`get_timeline`, then `watch_video` through the edit. Note which shots are too dark, too warm, too green or too flat, and which one looks best.",
			"`keep_version`, so the person can compare.",
			"Set the best shot right first: `auto_color`, then fine-tune until white is white and skin looks like skin. This is the reference.",
			"`match_color` the shots of the same scene to it. Shots of another place or time of day may look different: give each scene its own reference. For more clips from one file, `copy_grade`.",
			"Look at neighbouring shots next to each other with `watch_video` around every cut. Where a match went too far, do it again with a lower strength.",
			"Only then a look for the whole edit, and only if the person wants one: one `add_effect_layer` over everything, gentle.",
			CHECK,
			REPORT,
		],
	},
	{
		name: "vertical",
		title: "Turn an edit into a vertical video",
		description: "A 9:16 copy for TikTok, Reels and Shorts that follows what matters, with captions that can be read.",
		steps: [
			"`get_timeline` and `watch_video` once through, so you know who or what each shot is about.",
			"`reframe_timeline` with 9:16. It works on a copy; the original stays as it is.",
			"`watch_video` through the copy. For every shot ask: is the right person or thing in the picture, all the way through? Correct it with `update_clip` (x moves the picture sideways) or `animate_property` where the subject moves.",
			"Two people far apart don't fit: show the one who speaks, and cut to the other when they answer.",
			"Phones cover the edges: keep titles and faces out of the top tenth, the bottom fifth and the right edge.",
			"Captions: most people watch without sound. `add_captions` or `style_captions`, large, a few words at a time, above the bottom fifth.",
			"The first two seconds decide: begin with the strongest picture or sentence. Suggest a shorter version when it is longer than 60 seconds.",
			CHECK,
			REPORT,
		],
	},
	{
		name: "review",
		title: "Watch the edit and give notes",
		description: "Honest notes on the edit with times, without changing anything.",
		steps: [
			"Change nothing. `get_timeline`, then `watch_video` through the whole edit in stretches and `listen` through its sound.",
			"Look for: a slow start, shots that stay too long, cuts in the middle of a word or a movement, picture and sound that don't fit, voices too quiet under music, colour or brightness that jumps between shots, spelling mistakes, text that is too short on screen to be read, empty frames.",
			"Give the five to ten notes that matter most, the biggest first. Each with its time, what is wrong, and what you would do.",
			"Say what works well too, so it isn't cut away. Then offer to make the changes.",
		],
	},
	{
		name: "chat",
		title: "Take requests from the editor's chat",
		description: "Stay with the person while they edit: do what they type in the chat beside the timeline.",
		steps: [
			"Call `wait_for_message`. It returns what the person typed, what they have selected, where the playhead is and which part is marked. That is what they mean by \"this\", \"here\" and \"this part\".",
			"Do it with the tools. Do exactly what was asked and nothing beside it. For something bigger call `keep_version` first.",
			CHECK,
			"Answer with `say`: short, in their language, with done true when you are finished. If you need to know something, ask with `say`, and wait for the next message.",
			"Call `wait_for_message` again. When it returns without a message, call it again too, until the person tells you to stop.",
		],
	},
];

/** A workflow as the text an agent works from. */
export function describeWorkflow({ title, steps }, wish = "") {
	const asked = wish.trim();
	return [
		`${title}, in the AS: TIMELINE editor.`,
		...(asked ? [`What the person asked for: ${asked}`] : []),
		...steps.map((step, index) => `${index + 1}. ${step}`),
		"Follow what the person asks for where it differs from these steps. All times are in seconds.",
	].join("\n");
}

export function getWorkflow(name) {
	if (!name) return { workflows: workflows.map(({ name: id, description }) => ({ name: id, description })) };
	const found = workflows.find((workflow) => workflow.name === name);
	if (!found) throw new Error(`There is no workflow "${name}". There are: ${workflows.map(({ name: id }) => id).join(", ")}.`);
	return { name, description: found.description, steps: describeWorkflow(found) };
}
