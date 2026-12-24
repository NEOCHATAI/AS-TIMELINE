// The agent tool list: single source of truth for names, descriptions and
// argument schemas. The MCP server and CLI publish it, the app validates
// against it, and apps/web/src/agent/tools.ts implements each name.

import { workflows } from "./workflows.mjs";

const str = (description, extra = {}) => ({ type: "string", description, ...extra });
const num = (description, extra = {}) => ({ type: "number", description, ...extra });
const int = (description, extra = {}) => ({ type: "integer", description, ...extra });
const bool = (description) => ({ type: "boolean", description });

const object = (properties, required = []) => ({
	type: "object",
	properties,
	required,
	additionalProperties: false,
});

const seconds = (description) => num(description, { minimum: 0 });
const elementId = str("Clip id, from get_timeline.");

const textStyle = {
	x: num("Horizontal offset in pixels from the canvas centre (positive is right)."),
	y: num("Vertical offset in pixels from the canvas centre (positive is down)."),
	fontSize: num("Relative size; 15 is the default.", { minimum: 1 }),
	color: str("CSS colour, e.g. #ffffff."),
	fontFamily: str("Font name, e.g. Arial or any Google Font."),
	bold: bool("Bold weight."),
	italic: bool("Italic style."),
	align: str("Text alignment.", { enum: ["left", "center", "right"] }),
	backgroundColor: str("Draws a box behind the text in this colour."),
};

const CLIP_PROPERTIES = ["x", "y", "scale", "rotation", "opacity", "volumeDb", "tilt", "turn", "depth"];
const fraction = (description) => num(description, { minimum: 0, maximum: 1 });

const maskSettings = {
	params: {
		type: "object",
		description:
			"Its settings. centerX, centerY, width and height are shares of the clip, counted from its middle: centerX -0.25 is a quarter of the width to the left. rotation is in degrees; feather (soft edge) and expansion (grow or shrink the edge) in canvas pixels; opacity from 0 to 1; inverted true for everything outside it. split has no size; text has content and fontSize.",
		additionalProperties: { type: ["number", "string", "boolean"] },
	},
	mode: str("How it joins the masks before it. Default add.", { enum: ["add", "subtract", "intersect"] }),
	use: str("cut: show only what is inside. effects: show the whole clip, with its effects only inside. Default cut.", { enum: ["cut", "effects"] }),
	effectIds: { type: "array", items: str("Effect id on this clip."), minItems: 1, description: "Keep only these effects inside it, and let the others count everywhere." },
};

export const tools = [
	{
		name: "get_status",
		description: "Check the editor is running, which project is open, undo state, and the names of all effects and transitions by category. find_effects gives their settings.",
		inputSchema: object({}),
		readOnly: true,
	},
	{
		name: "get_workflow",
		description: "How an experienced editor does a whole job with these tools, step by step. Read it before you start one. Without a name: what there is.",
		inputSchema: object({ name: str(workflows.map(({ name, title }) => `${name}: ${title}`).join(". "), { enum: workflows.map(({ name }) => name) }) }),
		readOnly: true,
	},
	{
		name: "list_projects",
		description: "List saved projects with their ids.",
		inputSchema: object({}),
		readOnly: true,
	},
	{
		name: "create_project",
		description: "Create a project and open it. Pass width and height for a fixed canvas (1080x1920 for vertical); otherwise the first clip sets it.",
		inputSchema: object(
			{
				name: str("Project name.", { minLength: 1 }),
				width: int("Canvas width in pixels.", { minimum: 16, maximum: 7680 }),
				height: int("Canvas height in pixels.", { minimum: 16, maximum: 7680 }),
				fps: num("Frames per second.", { minimum: 1, maximum: 240 }),
			},
			["name"],
		),
	},
	{
		name: "open_project",
		description: "Open a saved project in the editor.",
		inputSchema: object({ projectId: str("Project id from list_projects.") }, ["projectId"]),
	},
	{
		name: "close_project",
		description: "Save and close the open project.",
		inputSchema: object({}),
	},
	{
		name: "get_timeline",
		description: "Read the open project: canvas, tracks, clips (times in seconds), imported media and all timelines (compound and multicam clips have one inside).",
		inputSchema: object({}),
		readOnly: true,
	},
	{
		name: "import_media",
		description:
			"Bring files from this computer into the open project: video, audio and images, and also LUTs (.cube, .3dl), shader effects and transitions (.fs, .glsl, .dctl or a .zip of them), fonts, subtitles (.srt, .vtt, .ass), Lottie animations (.json, .lottie) and timelines from other editors (.otio, .xml, .fcpxml, .edl). Give a timeline's media files in the same call.",
		inputSchema: object(
			{
				place: str("Where a timeline from another editor goes. \"this timeline\" replaces what is open now (undoable). Default: a new scene, unless the timeline is empty.", {
					enum: ["this timeline", "new scene"],
				}),
				paths: {
					type: "array",
					items: str("Absolute file path."),
					minItems: 1,
					maxItems: 50,
					description: "Absolute paths.",
				},
			},
			["paths"],
		),
	},
	{
		name: "add_clip",
		description: "Put imported media on the timeline. Without start, video and images are appended after the last clip and audio starts at 0.",
		inputSchema: object(
			{
				mediaId: str("Media id from import_media or get_timeline."),
				start: seconds("Timeline position in seconds."),
				duration: num("Length on the timeline in seconds.", { minimum: 0.05 }),
				sourceStart: seconds("Skip this many seconds from the beginning of the source."),
				trackId: str("Target track; omit to choose automatically."),
			},
			["mediaId"],
		),
	},
	{
		name: "add_text",
		description: "Add a text or title clip.",
		inputSchema: object(
			{
				text: str("The text to show.", { minLength: 1 }),
				start: seconds("Timeline position in seconds."),
				duration: num("Seconds on screen (default 5).", { minimum: 0.05 }),
				trackId: str("Target text track; omit to choose automatically."),
				...textStyle,
			},
			["text", "start"],
		),
	},
	{
		name: "add_captions",
		description: "Add timed subtitles on a new text track, wrapped and positioned for the canvas.",
		inputSchema: object(
			{
				cues: {
					type: "array",
					minItems: 1,
					maxItems: 2000,
					description: "Non-overlapping subtitle cues.",
					items: object(
						{
							start: seconds("Start in seconds."),
							end: seconds("End in seconds."),
							text: str("Caption text.", { minLength: 1 }),
						},
						["start", "end", "text"],
					),
				},
				fontSize: textStyle.fontSize,
				color: textStyle.color,
			},
			["cues"],
		),
	},
	{
		name: "update_clip",
		description: "Change a clip: move, trim, speed, volume, transform or text. Only pass what should change. Returns the clip as it now is.",
		inputSchema: object(
			{
				elementId,
				trackId: str("Move to this track."),
				start: seconds("New timeline position. The first clip on the main track always sits at 0."),
				duration: num("New length on the timeline in seconds.", { minimum: 0.05 }),
				sourceStart: seconds("New in-point within the source."),
				speed: num("Playback rate for video/audio, 1 is normal. Replaces a speed ramp.", { minimum: 0.01, maximum: 20 }),
				speedRamp: {
					description: "Speed that changes along the clip: a ready-made ramp, or your own points. The clip's length follows from it.",
					anyOf: [
						{ type: "string", enum: ["ease-up", "ease-down", "hero", "bullet", "pulse", "jump-in", "jump-out", "breathe"] },
						{
							type: "array",
							minItems: 2,
							maxItems: 24,
							items: object(
								{
									at: num("Place in the clip's footage, 0 start to 1 end.", { minimum: 0, maximum: 1 }),
									speed: num("Speed there. It eases from point to point.", { minimum: 0.1, maximum: 10 }),
								},
								["at", "speed"],
							),
						},
					],
				},
				reverse: bool("Play backwards, picture and sound."),
				keepPitch: bool("Keep voices and music at their normal pitch when the speed changes. On by default."),
				slowMotion: {
					type: "string",
					enum: ["off", "blend", "smooth"],
					description: "How frames are made up when a video plays slower than it was filmed. smooth follows the movement.",
				},
				volumeDb: num("Volume in decibels, 0 is unchanged.", { minimum: -60, maximum: 20 }),
				muted: bool("Mute the clip."),
				opacity: num("0 transparent to 1 opaque.", { minimum: 0, maximum: 1 }),
				scale: num("Uniform scale, 1 is original fit.", { minimum: 0.01 }),
				rotation: num("Degrees.", { minimum: -360, maximum: 360 }),
				threeD: bool("Make it a 3D layer, which can tilt, turn, stand nearer or farther, and is seen by the 3D camera (add_camera)."),
				tilt: num("3D: degrees, positive leans the top away. Makes the clip a 3D layer.", { minimum: -3600, maximum: 3600 }),
				turn: num("3D: degrees, positive moves the right side away. Makes the clip a 3D layer.", { minimum: -3600, maximum: 3600 }),
				depth: num("3D: pixels away from the viewer, negative is nearer. Makes the clip a 3D layer.", { minimum: -100000, maximum: 100000 }),
				hidden: bool("Hide the clip."),
				text: str("New text for a text clip."),
				...textStyle,
			},
			["elementId"],
		),
	},
	{
		name: "split_clip",
		description: "Cut a clip in two at a timeline time.",
		inputSchema: object({ elementId, time: seconds("Timeline time in seconds.") }, ["elementId", "time"]),
	},
	{
		name: "delete_clips",
		description: "Remove clips from the timeline (undoable).",
		inputSchema: object(
			{ elementIds: { type: "array", items: elementId, minItems: 1, description: "Clip ids." } },
			["elementIds"],
		),
		destructive: true,
	},
	{
		name: "add_effect",
		description: "Apply a visual effect to a clip. find_effects lists effects with their parameters.",
		inputSchema: object(
			{
				elementId,
				effect: str("Effect type, e.g. blur."),
				params: { type: "object", description: "Effect parameters, e.g. {\"intensity\": 30}." },
			},
			["elementId", "effect"],
		),
	},
	{
		name: "animate_effect",
		description: "Animate one setting of an effect on a clip, or of an effect layer such as the 3D camera, with keyframes (it eases between them). Times are timeline seconds inside the clip. Example: fade a blur in with [{time: 2, value: 0}, {time: 3, value: 60}].",
		inputSchema: object(
			{
				elementId,
				effectId: str("Effect id from get_timeline. Leave out for an effect layer."),
				param: str("The setting to animate, e.g. exposure. Numbers, switches, choices and colours animate."),
				keyframes: {
					type: "array",
					minItems: 1,
					description: "Keyframes to set.",
					items: {
						type: "object",
						properties: { time: seconds("Timeline seconds."), value: { description: "A number, true/false, choice or colour." } },
						required: ["time", "value"],
						additionalProperties: false,
					},
				},
			},
			["elementId", "param", "keyframes"],
		),
	},
	{
		name: "update_effect",
		description: "Change the settings of an effect that is on a clip already, or of an effect layer. Also switches it off and on, to compare. What you leave out stays as it is.",
		inputSchema: object(
			{
				elementId,
				effectId: str("Effect id from get_timeline. Leave out for an effect layer."),
				params: { type: "object", description: "The settings to change, e.g. {\"exposure\": 0.4}. find_effects lists them." },
				enabled: bool("false switches it off without losing its settings."),
			},
			["elementId"],
		),
	},
	{
		name: "remove_effect",
		description: "Remove an effect from a clip.",
		inputSchema: object({ elementId, effectId: str("Effect id from get_timeline.") }, ["elementId", "effectId"]),
	},
	{
		name: "add_effect_layer",
		description: "Apply an effect to everything on screen for a stretch of time (an adjustment layer).",
		inputSchema: object(
			{
				effect: str("Effect type from find_effects, e.g. vhs."),
				start: seconds("Timeline position in seconds."),
				duration: num("Length in seconds (default 5).", { minimum: 0.05 }),
				params: { type: "object", description: "Effect parameters, e.g. {\"intensity\": 40}." },
			},
			["effect", "start"],
		),
	},
	{
		name: "set_transition",
		description: "Set how a clip arrives (edge in) or leaves (edge out). With edge in on a clip that touches the previous one, it transitions between the two. Clip lengths don't change.",
		inputSchema: object(
			{
				elementId,
				type: str("Transition type from find_effects, e.g. fade, or none to remove."),
				params: { type: "object", description: "Settings of transitions that have any, from find_effects." },
				duration: num("Seconds (default 0.5).", { minimum: 0.1, maximum: 3 }),
				edge: str("in (default) or out.", { enum: ["in", "out"] }),
			},
			["elementId", "type"],
		),
	},
	{
		name: "set_all_transitions",
		description: "Put the same transition on every cut of the main track.",
		inputSchema: object(
			{
				type: str("Transition type from find_effects, or none to remove them all."),
				duration: num("Seconds (default 0.5).", { minimum: 0.1, maximum: 3 }),
			},
			["type"],
		),
	},
	{
		name: "find_effects",
		description: "Search the effects or transitions by words or category. Returns each one's type and settings, for add_effect, add_effect_layer and set_transition.",
		inputSchema: object({
			kind: str("Default effect.", { enum: ["effect", "transition"] }),
			query: str("Words to look for, e.g. old film, neon, page turn. Leave out to list them all."),
			category: str("Only this category."),
			limit: int("Most results to return, default 20.", { minimum: 1, maximum: 300 }),
		}),
		readOnly: true,
	},
	{
		name: "list_styles",
		description: "List ready-made designs and their ids: templates (whole edits), titles (with the names of their texts), text_looks, text_animations, motions, caption_styles, voices, shapes or camera_moves.",
		inputSchema: object(
			{ kind: str("What to list.", { enum: ["templates", "titles", "text_looks", "text_animations", "motions", "caption_styles", "voices", "shapes", "camera_moves"] }) },
			["kind"],
		),
		readOnly: true,
	},
	{
		name: "add_title",
		description: "Add an animated title design such as a lower third, opener, quote, countdown or end card, with your own words. It becomes normal clips that can be edited one by one.",
		inputSchema: object(
			{
				template: str("Title id from list_styles, kind titles."),
				start: seconds("Timeline position in seconds."),
				texts: { type: "object", description: "Your words by text name, e.g. {\"Name\": \"Ana Ruiz\", \"Role\": \"Pilot\"}. Others keep their sample words." },
			},
			["template", "start"],
		),
	},
	{
		name: "add_shape",
		description: "Add a shape such as a rectangle, arrow, speech bubble or progress bar.",
		inputSchema: object(
			{
				shape: str("Shape id from list_styles, kind shapes."),
				start: seconds("Timeline position in seconds."),
				duration: num("Seconds on screen (default 5).", { minimum: 0.05 }),
				x: textStyle.x,
				y: textStyle.y,
				scale: num("1 is as tall as the canvas's short side.", { minimum: 0.01, maximum: 20 }),
				params: { type: "object", description: "The shape's settings, from list_styles." },
			},
			["shape", "start"],
		),
	},
	{
		name: "style_text",
		description: "Give text clips a ready-made look (font, colours, outline, glow). Words, size and place stay.",
		inputSchema: object(
			{ elementIds: { type: "array", items: elementId, minItems: 1, description: "Text clips." }, look: str("Look id from list_styles, kind text_looks.") },
			["elementIds", "look"],
		),
	},
	{
		name: "set_motion",
		description: "Animate how clips arrive, leave or move while on screen, with a preset. Text clips use text_animations from list_styles, other clips use motions.",
		inputSchema: object(
			{
				elementIds: { type: "array", items: elementId, minItems: 1, description: "Clips, either all text or none." },
				phase: str("in, out, or loop for the whole time.", { enum: ["in", "out", "loop"] }),
				preset: str("Preset id from list_styles, or none to remove it."),
				duration: num("Seconds, for in and out. 0 is the preset's own.", { minimum: 0, maximum: 10 }),
				intensity: num("Percent, 100 is normal.", { minimum: 0, maximum: 300 }),
				speed: num("Percent, for loops on clips that aren't text.", { minimum: 5, maximum: 500 }),
				unit: str("Text only: what moves one after another.", { enum: ["auto", "char", "word", "line", "all"] }),
				order: str("Text only.", { enum: ["auto", "forward", "backward", "center", "edges", "random"] }),
				stagger: num("Text only: percent of overlap between letters or words.", { minimum: 0, maximum: 100 }),
			},
			["elementIds", "phase", "preset"],
		),
	},
	{
		name: "animate_property",
		description: "Keyframe a clip's own position, size, rotation, opacity, volume, or tilt, turn and depth of a 3D layer. Times are timeline seconds inside the clip; it eases between them.",
		inputSchema: object(
			{
				elementId,
				property: str("x and y are pixels from the centre.", { enum: CLIP_PROPERTIES }),
				keyframes: {
					type: "array",
					minItems: 1,
					maxItems: 500,
					description: "Keyframes to set.",
					items: object({ time: seconds("Timeline seconds."), value: num("The value at that time.") }, ["time", "value"]),
				},
			},
			["elementId", "property", "keyframes"],
		),
	},
	{
		name: "set_formula",
		description: "Drive a setting with a formula instead of keyframes, like an expression in After Effects. value is the setting's own value, time the seconds since the clip began. Examples: wiggle(3, 40), value + time * 90, value * (0.8 + 0.2 * sin(time * 6)), loop(). An empty formula removes it.",
		inputSchema: object(
			{
				elementId,
				property: str("The clip's own setting.", { enum: CLIP_PROPERTIES }),
				param: str("Or a number setting of an effect, e.g. intensity."),
				effectId: str("With param: the effect on the clip. Leave out for an effect layer."),
				formula: str("The formula, or empty to remove it."),
			},
			["elementId", "formula"],
		),
	},
	{
		name: "stabilize_clip",
		description: "Steady a shaky video clip. It looks through the footage first, which takes a while for long clips.",
		inputSchema: object(
			{
				elementId,
				mode: str("smooth keeps the camera's movement but makes it even; lock holds the picture still.", { enum: ["smooth", "lock"] }),
				smoothness: num("Percent, default 50.", { minimum: 0, maximum: 100 }),
				maxZoom: num("The most the picture may be enlarged to hide moving edges, in percent. Default 25.", { minimum: 0, maximum: 100 }),
				remove: bool("Turn steadying off."),
			},
			["elementId"],
		),
	},
	{
		name: "cut_out",
		description:
			"Remove the background behind a person or thing, without a green screen, so clips on tracks below show through. Runs on this computer; the first use downloads a file (26 MB for people, 115 MB for anything). A photo becomes a new transparent picture; a video keeps its background stored, so remove brings it back.",
		inputSchema: object(
			{
				elementId,
				subject: str("people is fast and good with hair; anything finds the main object, such as an animal or a product. Default people.", { enum: ["people", "anything"] }),
				edge: num("Shrinks (negative) or grows what is kept. Videos only. Default 0.", { minimum: -100, maximum: 100 }),
				softness: num("How gradual the edge is. Videos only. Default 10.", { minimum: 0, maximum: 100 }),
				keepBackground: bool("Take the subject out and keep the background. Videos only."),
				remove: bool("Bring a video's background back."),
			},
			["elementId"],
		),
	},
	{
		name: "track_object",
		description: "Follow something in a video clip, and optionally use it: attach another clip (text, picture, sticker) so it moves along, hide it (blur, pixels, black), or keep it in the centre of the frame. Look at the clip first with watch_media to place the box.",
		inputSchema: object(
			{
				elementId,
				time: seconds("Timeline time at which the box fits the target. It is followed from there both ways."),
				box: {
					...object(
						{
							x: fraction("Left side."),
							y: fraction("Top side."),
							width: num("Width.", { minimum: 0.005, maximum: 1 }),
							height: num("Height.", { minimum: 0.005, maximum: 1 }),
						},
						["x", "y", "width", "height"],
					),
					description: "Around the target, as fractions (0 to 1) of the clip's own picture, not of the canvas.",
				},
				use: str("What to do with it. report (default) only returns its path.", { enum: ["report", "attach", "blur", "pixels", "black", "center"] }),
				riderId: str("With attach: the clip that moves along. It must overlap in time."),
				onTop: bool("With attach: put it right on the target. Otherwise it keeps its distance."),
				withSize: bool("With attach: grow and shrink with the target. On by default."),
				withTurn: bool("With attach: turn with the target. On by default."),
			},
			["elementId", "time", "box"],
		),
	},
	{
		name: "add_camera",
		description: "Add a 3D camera layer, with a ready-made move if you like. It films every clip that is a 3D layer (update_clip with threeD); flat clips stay put. Animate its settings with animate_effect.",
		inputSchema: object(
			{
				start: seconds("Timeline position in seconds."),
				duration: num("Length in seconds (default 5).", { minimum: 0.05 }),
				move: str("Ready-made move over the whole length.", { enum: ["push-in", "pull-out", "orbit", "slide", "rise", "fly-over", "swoop", "dolly-zoom"] }),
				settings: { type: "object", description: "Settings of camera-3d from find_effects, e.g. {\"orbit\": 20, \"blur\": 40}." },
			},
			["start"],
		),
	},
	{
		name: "make_compound",
		description: "Turn several clips into one clip with its own timeline inside (a nested sequence or precomp). Effects, speed and motion then apply to all of it at once.",
		inputSchema: object({ elementIds: { type: "array", items: elementId, minItems: 1, description: "Clip ids." }, name: str("Its name.", { minLength: 1 }) }, ["elementIds"]),
	},
	{
		name: "break_compound",
		description: "Put the clips of a compound clip back on this timeline.",
		inputSchema: object({ elementId }, ["elementId"]),
	},
	{
		name: "open_timeline",
		description: "Choose which timeline is open; all other tools work on the open one. Pass a compound clip, a timeline id from get_timeline, or back.",
		inputSchema: object({ elementId: str("A compound or multicam clip to look inside."), timelineId: str("Or a timeline id."), back: bool("Or go back to the timeline around this one.") }),
	},
	{
		name: "add_timeline_clip",
		description: "Add another timeline of the project as a clip on the open one.",
		inputSchema: object({ timelineId: str("Timeline id from get_timeline."), start: seconds("Timeline position. Default is the playhead.") }, ["timelineId"]),
	},
	{
		name: "make_multicam",
		description: "Turn recordings of the same moment into one multicam clip. They are lined up by their sound. Put each camera on its own track first; an audio clip can be the sound recorder.",
		inputSchema: object({ elementIds: { type: "array", items: elementId, minItems: 2, description: "Two or more video clips, and audio clips if there are any." }, name: str("Its name.", { minLength: 1 }) }, ["elementIds"]),
	},
	{
		name: "switch_camera",
		description: "Show another camera of a multicam clip: from a time on, which cuts the clip there, or in the whole clip. Go from left to right and use the id of the returned clip for the next cut.",
		inputSchema: object({ elementId, camera: int("Camera number, from 1.", { minimum: 1 }), time: seconds("Cut here. Leave out to change the whole clip.") }, ["elementId", "camera"]),
	},
	{
		name: "apply_template",
		description: "Make a finished edit from photos and videos with a ready-made template: cuts, movement, transitions and titles. A song among the media goes under it. Everything can be edited afterwards.",
		inputSchema: object(
			{
				template: str("Template id from list_styles, kind templates."),
				mediaIds: { type: "array", items: str("Media id."), minItems: 1, description: "Media in the order it should appear." },
				start: seconds("Timeline position, default 0."),
			},
			["template", "mediaIds"],
		),
	},
	{
		name: "search_stock",
		description: "Search free stock photos, videos and sounds (Wikimedia Commons, NASA, Openverse). The words go to those sites. Only works that may be used in any video are listed; most ask for a credit.",
		inputSchema: object(
			{
				kind: str("What to look for.", { enum: ["image", "video", "audio"] }),
				query: str("Words to look for.", { minLength: 1 }),
				page: int("Page of results, from 1.", { minimum: 1, maximum: 50 }),
				shareAlike: bool("Also list works whose licence asks you to share your video the same way."),
			},
			["kind", "query"],
		),
		readOnly: true,
	},
	{
		name: "add_stock",
		description: "Download a result of search_stock into the project's media. Returns the credits text to put in the video's description.",
		inputSchema: object({ itemId: str("Id from search_stock."), start: seconds("Also put it on the timeline here.") }, ["itemId"]),
	},
	{
		name: "style_captions",
		description: "Change how all captions look, including word-by-word karaoke styles.",
		inputSchema: object(
			{
				style: str("Style id from list_styles, kind caption_styles."),
				place: str("Where they sit.", { enum: ["top", "middle", "bottom"] }),
				size: num("1 is the style's own size.", { minimum: 0.3, maximum: 3 }),
				maxChars: int("Longest line.", { minimum: 4, maximum: 80 }),
				maxLines: int("Lines at once.", { minimum: 1, maximum: 4 }),
			},
			["style"],
		),
	},
	{
		name: "set_mixer",
		description: "Set the master volume, or one track's volume, pan, solo or mute. Returns the whole mixer; call it with nothing to only read it.",
		inputSchema: object({
			masterVolumeDb: num("Master volume in decibels.", { minimum: -60, maximum: 12 }),
			trackId: str("Track id from get_timeline."),
			volumeDb: num("The track's volume in decibels.", { minimum: -60, maximum: 12 }),
			pan: num("-100 left to 100 right.", { minimum: -100, maximum: 100 }),
			solo: bool("Hear only this track."),
			muted: bool("Mute the track."),
		}),
	},
	{
		name: "set_voice",
		description: "Give clips with speech a sound such as clean, podcast, radio, phone or robot.",
		inputSchema: object(
			{ elementIds: { type: "array", items: elementId, minItems: 1, description: "Video or audio clips." }, preset: str("Voice id from list_styles, kind voices. original removes it.") },
			["elementIds", "preset"],
		),
	},
	{
		name: "remove_silences",
		description: "Cut the pauses out of clips and close the gaps.",
		inputSchema: object(
			{
				elementIds: { type: "array", items: elementId, minItems: 1, description: "Video or audio clips." },
				minSeconds: num("Leave shorter pauses in. Default 0.5.", { minimum: 0.05, maximum: 30 }),
				paddingSeconds: num("Keep this much around the words. Default 0.1.", { minimum: 0, maximum: 5 }),
				thresholdDb: num("Quieter than this is silence. Default: worked out from the sound.", { minimum: -90, maximum: 0 }),
			},
			["elementIds"],
		),
	},
	{
		name: "duck_music",
		description: "Lower the music while someone talks. Finds music and speech by itself unless told which clips. The result is volume keyframes.",
		inputSchema: object({
			musicIds: { type: "array", items: elementId, description: "Clips to lower." },
			voiceIds: { type: "array", items: elementId, description: "Clips to make room for." },
			amountDb: num("How much quieter. Default 12.", { minimum: 1, maximum: 60 }),
			remove: bool("Undo ducking on musicIds instead."),
		}),
	},
	{
		name: "normalize_audio",
		description: "Bring the whole mix, or each given clip, to a loudness: -14 for YouTube, TikTok and Spotify, -16 for podcasts, -23 for TV.",
		inputSchema: object({
			targetLufs: num("Default -14.", { minimum: -40, maximum: -5 }),
			elementIds: { type: "array", items: elementId, description: "Only these clips, one by one." },
		}),
	},
	{
		name: "mark_beats",
		description: "Find the beat of the music and put markers on it, so clips snap to it.",
		inputSchema: object({
			elementIds: { type: "array", items: elementId, description: "The music. Default: the whole mix." },
			every: int("1 marks each beat (default), 4 usually each bar.", { minimum: 1, maximum: 64 }),
			remove: bool("Take the beat markers away instead."),
		}),
	},
	{
		name: "split_at_scenes",
		description: "Find where the shots change inside a video clip and cut it there.",
		inputSchema: object(
			{ elementId, sensitivity: num("0 finds only hard cuts, 1 also softer changes. Default 0.5.", { minimum: 0, maximum: 1 }) },
			["elementId"],
		),
	},
	{
		name: "export_timeline",
		description: "Save the edit itself for another editor or website: .otio or .xml (Premiere, Resolve), .fcpxml (Final Cut, Resolve), .edl, subtitles as .srt or .vtt, or YouTube chapters as .txt.",
		inputSchema: object(
			{
				path: str("Absolute output path ending in one of those."),
				mediaFolder: str("Folder the original media is in, so the other editor finds it."),
				overwrite: bool("Replace the file if it exists. Default false."),
			},
			["path"],
		),
	},
	{
		name: "press",
		description: "Use one of the editor's own commands on a selection, the same as its keyboard shortcut. Returns the timeline.",
		inputSchema: object(
			{
				action: str("The command.", {
					enum: [
						"split", "split-all", "split-left", "split-right", "cut-selected", "copy-selected", "paste-copied", "duplicate-selected",
						"ripple-delete-selected", "delete-selected", "toggle-source-audio", "toggle-elements-muted-selected",
						"toggle-elements-visibility-selected", "toggle-bookmark", "toggle-snapping", "toggle-ripple-editing", "previous-cut", "next-cut",
						"select-all", "deselect-all", "toggle-loop", "timeline-zoom-fit", "workspace-edit", "workspace-color", "workspace-audio", "toggle-scopes", "save-project",
					],
				}),
				elementIds: { type: "array", items: elementId, description: "Select these clips first. Splitting happens at the playhead; see set_playhead." },
			},
			["action"],
		),
	},
	{
		name: "set_playhead",
		description: "Move the playhead.",
		inputSchema: object({ time: seconds("Seconds.") }, ["time"]),
	},
	{
		name: "playback",
		description: "Play or pause the preview.",
		inputSchema: object({ action: str("play or pause.", { enum: ["play", "pause"] }) }, ["action"]),
	},
	{
		name: "capture_frame",
		description: "Render one frame of the edit as a PNG, to check how it looks.",
		inputSchema: object({
			time: seconds("Timeline time; defaults to the playhead."),
			maxWidth: int("Largest image width in pixels (default 960).", { minimum: 64, maximum: 3840 }),
		}),
		readOnly: true,
	},
	{
		name: "watch_video",
		description:
			"Watch a stretch of the edit: returns one picture with evenly spaced frames, each labelled with its timeline second, exactly as it would export. Use a short range with more frames to judge motion, a long one for an overview.",
		inputSchema: object({
			start: seconds("First second. Default 0."),
			end: seconds("Last second. Default: the end of the timeline."),
			frames: int("How many frames, default 12.", { minimum: 1, maximum: 36 }),
			width: int("Picture width in pixels, default 1500.", { minimum: 400, maximum: 3000 }),
		}),
		readOnly: true,
	},
	{
		name: "watch_media",
		description:
			"Watch an imported video before editing it: timed frames of the source file and, if asked, the exact seconds where its shots change.",
		inputSchema: object(
			{
				mediaId: str("Media id, from import_media or get_timeline."),
				start: seconds("First second of the file. Default 0."),
				end: seconds("Last second of the file. Default: its end."),
				frames: int("How many frames, default 12.", { minimum: 1, maximum: 36 }),
				width: int("Picture width in pixels, default 1500.", { minimum: 400, maximum: 3000 }),
				findShots: bool("Also list shot changes. Reads every frame, so it takes longer on long files."),
			},
			["mediaId"],
		),
		readOnly: true,
	},
	{
		name: "listen",
		description:
			"Hear a stretch of the edit: a labelled spectrogram picture plus numbers for loudness, silences, tempo and beats, tone balance and where someone talks, all in timeline seconds and from the same mix that exports. Set sound if you can hear audio yourself.",
		inputSchema: object({
			start: seconds("First second. Default 0."),
			end: seconds("Last second. Default: the end of the timeline."),
			sound: bool("Also return the sound itself as a WAV, up to 60 seconds. Default false."),
		}),
		readOnly: true,
	},
	{
		name: "look_at_app",
		description: "Picture of the app window as the person sees it: timeline, viewer and panels.",
		inputSchema: object({}),
		readOnly: true,
	},
	{
		name: "transcribe",
		description:
			"Writes down what is said on the timeline, sentence by sentence with timeline seconds. Runs on this computer; the first use downloads the speech model. Can also place the words as captions.",
		inputSchema: object({
			language: str("Two-letter code of the language that is spoken, such as en. Default en, so always pass it for other languages."),
			model: str("Bigger is more accurate and slower. Default whisper-small.", {
				enum: ["whisper-tiny", "whisper-small", "whisper-medium", "whisper-large-v3-turbo"],
			}),
			words: bool("Include the time of every single word."),
			addCaptions: bool("Put captions on the timeline, timed to the words."),
		}),
	},
	{
		name: "export_video",
		description: "Render the project to a video or sound file on this computer.",
		inputSchema: object(
			{
				path: str("Absolute output path ending in .mp4, .mov, .webm, .m4a or .wav."),
				quality: str("Default high.", { enum: ["low", "medium", "high", "very_high"] }),
				codec: str("Default: H.264 (avc), or VP9 for .webm. hevc and av1 make smaller files.", {
					enum: ["avc", "hevc", "av1", "vp9"],
				}),
				shortSide: int("Length of the shorter side: 720, 1080, 1440, 2160. Default: the project's size.", {
					minimum: 144,
					maximum: 4320,
				}),
				start: seconds("Export from this second. Default 0."),
				end: seconds("Export up to this second. Default: the end."),
				includeAudio: bool("Default true."),
				overwrite: bool("Replace the file if it exists. Default false."),
			},
			["path"],
		),
	},
	{
		name: "undo",
		description: "Undo the last edit.",
		inputSchema: object({}),
	},
	{
		name: "redo",
		description: "Redo the last undone edit.",
		inputSchema: object({}),
	},
	{
		name: "transcribe_script",
		description: "Listen to the clips on the timeline and keep what is said with the project, word by word. Needed once before the other script tools; after cuts and moves it stays right. Runs on this computer; the first use downloads the speech model. For a plain transcript or captions use transcribe.",
		inputSchema: object({
			language: str("Two-letter code of the language that is spoken, such as en. Default en, so always pass it for other languages."),
			again: bool("Listen again to what was heard before, for example in another language. Default false."),
			withMusic: bool("Also listen to files that sound like music. Default false."),
		}),
	},
	{
		name: "get_script",
		description: "What is said on the timeline now, sentence by sentence with timeline seconds. [sound] is a sound without a word, often an um.",
		inputSchema: object({}),
		readOnly: true,
	},
	{
		name: "cut_words",
		description: "Cut the video by its text: quote words from get_script, and they are cut out on all tracks and the gaps closed. The cuts fall in the quiet between words, and captions move along. One undo step for all quotes. The best way to tighten an interview or remove a bad take.",
		inputSchema: object(
			{
				quotes: {
					type: "array",
					minItems: 1,
					maxItems: 200,
					description: "What to cut.",
					items: object({ text: str("The words, exactly as in the script.", { minLength: 1 }), at: seconds("About when they are said, for words said more than once.") }, ["text"]),
				},
			},
			["quotes"],
		),
	},
	{
		name: "correct_word",
		description: "Spell a word another way in the script and in the captions made from it, for example a name that was misheard. The video stays as it is.",
		inputSchema: object(
			{ word: str("The word as it is now.", { minLength: 1 }), correct: str("How it should be.", { minLength: 1 }), at: seconds("Only where it is said about then. Default: everywhere.") },
			["word", "correct"],
		),
	},
	{
		name: "find_filler_words",
		description: "List um, uh and stutters in the script with the words around them. isMaybe means it may be meant: listen first.",
		inputSchema: object({ withPhrases: bool("Also phrases such as you know, like, sort of. Default false.") }),
		readOnly: true,
	},
	{
		name: "cut_filler_words",
		description: "Cut filler words and close the gaps, as one undo step.",
		inputSchema: object({
			ids: { type: "array", items: str("Id from find_filler_words."), description: "Only these. Default: all that are certain." },
			withPhrases: bool("Also phrases such as you know, like, sort of. Default false."),
		}),
	},
	{
		name: "list_voices",
		description: "The voices of this computer for reading text aloud, with their languages.",
		inputSchema: object({}),
		readOnly: true,
	},
	{
		name: "read_aloud",
		description: "Speak a text with one of the computer's voices and put it on an audio track. Runs on this computer.",
		inputSchema: object(
			{
				text: str("What to say.", { minLength: 1 }),
				at: seconds("Where on the timeline. Default: the playhead."),
				voiceId: str("Id from list_voices. Default: one that fits the project's language."),
				rate: num("1 is the voice's own speed.", { minimum: 0.5, maximum: 2 }),
			},
			["text"],
		),
	},
	{
		name: "read_titles_aloud",
		description: "Read titles or captions aloud, each at its own time. Texts too long for their place are read faster.",
		inputSchema: object({
			elementIds: { type: "array", items: elementId, description: "Titles or captions. Default: what is selected, or else all captions." },
			voiceId: str("Id from list_voices."),
			rate: num("1 is the voice's own speed.", { minimum: 0.5, maximum: 2 }),
		}),
	},
	{
		name: "mark_range",
		description: "Mark a part of the timeline, which then can be looped, exported or cut. Without start and end the marks are cleared. get_timeline shows what the person marked as markedPart: that is what they mean by \"this part\".",
		inputSchema: object({ start: seconds("Seconds. Default 0."), end: seconds("Seconds. Default: the end.") }),
	},
	{
		name: "cut_range",
		description: "Delete a part of the timeline on all tracks that aren't locked. Clips that reach into it are cut at its edges. Returns the timeline.",
		inputSchema: object(
			{ start: seconds("Seconds."), end: seconds("Seconds."), closeGap: bool("Move everything after it back. Default true.") },
			["start", "end"],
		),
	},
	{
		name: "place_media",
		description: "Put part of a media file on the timeline the way editors do: insert pushes everything after it back on all tracks, overwrite replaces what is there, append adds it after the last clip. Best for building an edit from the good parts of long files. add_clip puts whole files at exact places.",
		inputSchema: object(
			{
				mediaId: str("Media id."),
				from: seconds("Where the part starts in the file. Default 0."),
				to: seconds("Where the part ends in the file. Default: its end."),
				mode: str("How.", { enum: ["insert", "overwrite", "append"] }),
				time: seconds("Where on the timeline. Default: the playhead. Not used by append."),
			},
			["mediaId", "mode"],
		),
	},
	{
		name: "slip_clip",
		description: "Show an earlier or later part of a clip's footage. The clip keeps its place and length. Stops where the footage ends; movedBy says how far it went.",
		inputSchema: object({ elementId, seconds: num("Positive shows later footage, negative earlier.") }, ["elementId", "seconds"]),
	},
	{
		name: "slide_clip",
		description: "Move a clip while the clips it touches get longer and shorter to make room, so nothing else moves. movedBy says how far it went.",
		inputSchema: object({ elementId, seconds: num("Positive moves it later, negative earlier.") }, ["elementId", "seconds"]),
	},
	{
		name: "roll_cut",
		description: "Move the cut between two clips that touch: one gets longer, the other shorter, nothing else moves. movedBy says how far it went.",
		inputSchema: object(
			{ elementId, edge: str("Which cut of this clip. Default end.", { enum: ["start", "end"] }), seconds: num("Positive moves the cut later, negative earlier.") },
			["elementId", "seconds"],
		),
	},
	{
		name: "copy_clip_settings",
		description: "Give clips the look and settings of another clip, for example one colour grade on every shot. Without groups: everything that was changed on it, but not its speed.",
		inputSchema: object(
			{
				fromId: str("The clip to copy from."),
				toIds: { type: "array", items: elementId, minItems: 1, description: "The clips that get the settings." },
				groups: {
					type: "array",
					items: str("Group.", { enum: ["transform", "style", "color", "effects", "masks", "motion", "sound", "speed"] }),
					minItems: 1,
					description: "Only these groups.",
				},
			},
			["fromId", "toIds"],
		),
	},
	{
		name: "freeze_frame",
		description: "Hold the picture of a video clip at a moment. The clip is cut there, the still is put in between without sound, and what follows moves along. Returns the still and the timeline.",
		inputSchema: object({
			elementId: str("The clip. Default: the one that is seen at that time."),
			time: seconds("Where on the timeline, in seconds. Default: the playhead."),
			seconds: num("How long to hold it. Default 2.", { exclusiveMinimum: 0 }),
		}),
	},
	{
		name: "replace_clip",
		description: "Put another file of the project into a clip. Its place, effects, animation and other settings stay. Good for templates and for trying another take.",
		inputSchema: object({ elementId, mediaId: str("Media id."), from: seconds("Where to start in the new file. Default 0.") }, ["elementId", "mediaId"]),
	},
	{
		name: "lock_track",
		description: "Lock or unlock a track. Clips on a locked track can't be changed or moved by anyone, you included. If the person locked a track, ask before you unlock it.",
		inputSchema: object({ trackId: str("Track id, from get_timeline."), locked: bool("true locks it.") }, ["trackId", "locked"]),
	},
	{
		name: "link_clips",
		description: "Link clips so they are selected, moved, trimmed and deleted together, or take them apart with linked false. A video alone is linked with the sound that was taken out of it.",
		inputSchema: object(
			{ elementIds: { type: "array", items: elementId, minItems: 1, description: "Clip ids." }, linked: bool("Default true.") },
			["elementIds"],
		),
	},
	{
		name: "select_after",
		description: "Select every clip that starts at a time or later, on all tracks or on one. Returns their ids, for example for nudge_clips.",
		inputSchema: object({ time: seconds("Seconds. Default: the playhead."), trackId: str("Only this track.") }),
	},
	{
		name: "nudge_clips",
		description: "Move clips by single frames. They stop at the clips next to them. Linked clips come along. movedBy says how far they went.",
		inputSchema: object(
			{ elementIds: { type: "array", items: elementId, minItems: 1, description: "Clip ids." }, frames: int("Positive moves them later, negative earlier.") },
			["elementIds", "frames"],
		),
	},
	{
		name: "close_gaps",
		description: "Move the clips of a track up against each other. A gap before the first clip stays. Returns how many gaps were closed, and the timeline.",
		inputSchema: object({ trackId: str("Track id, from get_timeline.") }, ["trackId"]),
	},
	{
		name: "set_matte",
		description:
			"Track matte: show a clip only inside another one that lies above it, such as a video inside a title, a shape or a cut-out. The one above is then not seen itself. For a video and a title, put_video_inside_text does it in one go.",
		inputSchema: object(
			{
				elementId: str("The clip that is shown inside the other one."),
				mode: str("alpha: where the other clip is. luma: where it is bright. The inverted ones show the rest instead. off: the whole clip again.", { enum: ["alpha", "alpha-inverted", "luma", "luma-inverted", "off"] }),
				stencilId: str("The clip that gives the shape. Default: whatever lies directly above."),
			},
			["elementId", "mode"],
		),
	},
	{
		name: "put_video_inside_text",
		description: "Show videos or pictures inside the letters of a title, or inside a shape. Pass the title or shape and the clips; they have to overlap in time. Works with animated titles.",
		inputSchema: object({ elementIds: { type: "array", items: elementId, minItems: 2, description: "One title or shape, and the videos or pictures that go inside it." } }, ["elementIds"]),
	},
	{
		name: "set_parent",
		description: "Make clips move, grow and turn along with another clip, such as a label with the picture it belongs to. They stay where they are now. Leave parentId out to let go of them.",
		inputSchema: object(
			{
				elementIds: { type: "array", items: elementId, minItems: 1, description: "The clips that move along." },
				parentId: str("The clip they move with."),
				time: seconds("When they lie right in relation to each other. Default: the playhead."),
			},
			["elementIds"],
		),
	},
	{
		name: "add_controller",
		description: "Tie clips to a new invisible layer in their middle. Move, resize, turn or animate it (animate_property) and they all do the same as one thing.",
		inputSchema: object({ elementIds: { type: "array", items: elementId, minItems: 1, description: "The clips to tie together." }, time: seconds("When they lie right in relation to each other. Default: the playhead.") }, ["elementIds"]),
	},
	{
		name: "set_motion_blur",
		description: "Blur clips along their way when they move, turn or grow, as a film camera does. It makes fast slides and zooms look smooth, and does nothing for a clip that stands still.",
		inputSchema: object({
			elementIds: { type: "array", items: elementId, minItems: 1, description: "The clips." },
			on: bool("Default true."),
			shutterAngle: num("How much, for the whole project. 180 looks like film, more smears more.", { minimum: 30, maximum: 720 }),
		}),
	},
	{
		name: "add_mask",
		description: "Put a mask on a video, picture or shape: to cut the clip out, or to keep effects inside it and leave the rest of the picture as it was. A clip can have several. Returns the mask's id.",
		inputSchema: object(
			{
				elementId,
				type: str("Shape.", { enum: ["rectangle", "ellipse", "split", "cinematic-bars", "heart", "diamond", "star", "text"] }),
				...maskSettings,
			},
			["elementId", "type"],
		),
	},
	{
		name: "change_mask",
		description: "Change a mask, or take it away. What you leave out stays.",
		inputSchema: object({ elementId, maskId: str("Mask id, from get_timeline."), ...maskSettings, remove: bool("Take the mask away.") }, ["elementId", "maskId"]),
	},
	{
		name: "mask_target",
		description:
			"Put a soft oval on what track_object followed in a video, that keeps moving with it. To grade or blur only a face, or everything but the face (change_mask with inverted). First run track_object on the clip.",
		inputSchema: object(
			{
				elementId,
				use: str("effects: keep the clip's effects inside it. cut: show only what is inside it.", { enum: ["effects", "cut"] }),
				time: seconds("When it should fit exactly. Default: the playhead."),
			},
			["elementId", "use"],
		),
	},
	{
		name: "tie_mask",
		description: "Make a mask you have already placed move with what track_object followed in the clip, or stop it from moving.",
		inputSchema: object(
			{
				elementId,
				maskId: str("Mask id, from get_timeline."),
				tied: bool("Default true. false leaves it where it is."),
				withSize: bool("Grow and shrink with it. Default true."),
				withTurn: bool("Turn with it. Default true."),
				time: seconds("When it lies right. Default: the playhead."),
			},
			["elementId", "maskId"],
		),
	},
	{
		name: "auto_color",
		description: "Set white balance, light and contrast of clips from their own picture. It sets normal values of the grade-basic effect, so you can fine-tune them with update_effect. A good first step before a look.",
		inputSchema: object({ elementIds: { type: "array", items: elementId, minItems: 1, description: "Video and picture clips." } }, ["elementIds"]),
	},
	{
		name: "match_color",
		description: "Make clips look as if they were shot like another one: light, contrast, white balance and tint. The reference is a clip as it is graded now, or a video or picture from the library. Look at the result with watch_video.",
		inputSchema: object(
			{
				elementIds: { type: "array", items: elementId, minItems: 1, description: "Clips to change." },
				referenceId: str("The clip they should look like."),
				referenceMediaId: str("Or a file from the media library."),
				at: seconds("Take only this moment of the reference: seconds on the timeline for a clip, seconds in the file for a library file."),
				strength: num("0 to 100. Default 100.", { minimum: 0, maximum: 100 }),
			},
			["elementIds"],
		),
	},
	{
		name: "copy_grade",
		description: "Give other clips the colour grade of one clip, or every clip cut from the same file when toIds is left out. Their other effects stay.",
		inputSchema: object({ fromId: str("The clip with the grade."), toIds: { type: "array", items: elementId, minItems: 1, description: "Clips that get it." } }, ["fromId"]),
	},
	{
		name: "reframe_timeline",
		description:
			"Make a copy of the open timeline in another shape, for phones or feeds. Every clip fills the new picture and follows the person or the action in it, and titles move to where they can be read. The copy is then open, and the original stays as it is (open_timeline goes back). It finds the subject by movement, detail and skin colour, so look at the result with watch_video and correct clips that show the wrong part.",
		inputSchema: object({ shape: str("9:16 for TikTok, Reels and Shorts; 4:5 for feeds; 1:1 square.", { enum: ["9:16", "4:5", "1:1"] }) }, ["shape"]),
	},
	{
		name: "label_clips",
		description: "Give clips a colour on the timeline, to tell them apart. It doesn't change the video. Leave color out to take it away.",
		inputSchema: object(
			{
				elementIds: { type: "array", items: elementId, minItems: 1, description: "Clip ids." },
				color: str("Colour.", { enum: ["red", "orange", "gold", "green", "teal", "blue", "purple", "pink"] }),
			},
			["elementIds"],
		),
	},
	{
		name: "organize_media",
		description: "Sort the media library into folders. create makes one (with mediaIds in it), rename renames it, move puts mediaIds in folderId (or in no folder without one), delete removes the folder and keeps its files. Returns all folders.",
		inputSchema: object(
			{
				action: str("What to do.", { enum: ["create", "rename", "move", "delete"] }),
				folderId: str("Folder id."),
				name: str("Folder name.", { minLength: 1 }),
				mediaIds: { type: "array", items: str("Media id."), description: "Media ids." },
			},
			["action"],
		),
	},
	{
		name: "save_frame",
		description: "Save one frame of the edit as a picture file in full project size, for a thumbnail or cover. To look at a frame yourself use capture_frame.",
		inputSchema: object(
			{
				path: str("Absolute output path ending in .png or .jpg."),
				time: seconds("Seconds. Default: the playhead."),
				overwrite: bool("Replace the file if it exists. Default false."),
			},
			["path"],
		),
	},
	{
		name: "export_gif",
		description: "Save the edit, or part of it, as an animated GIF without sound. GIFs get big fast: keep it to a few seconds.",
		inputSchema: object(
			{
				path: str("Absolute output path ending in .gif."),
				width: int("Width in pixels. Default 480.", { minimum: 16, maximum: 1920 }),
				fps: num("Pictures per second. Default 15.", { minimum: 1, maximum: 50 }),
				start: seconds("From this second. Default 0."),
				end: seconds("Up to this second. Default: the end."),
				overwrite: bool("Replace the file if it exists. Default false."),
			},
			["path"],
		),
	},
	{
		name: "edit_many",
		description:
			"Run several editing tools in one go. Much faster than separate calls, and one single undo step for the person. If a step fails, everything is taken back. A later step can use what an earlier one returned: \"$1.id\" is the id from step 1. Use it whenever you know two or more edits in advance.",
		inputSchema: object(
			{
				steps: {
					type: "array",
					minItems: 1,
					maxItems: 100,
					description: "The tools to run, in order.",
					items: object(
						{
							tool: str("Name of an editing tool. Not for looking, listening, importing, exporting, or opening projects."),
							args: { type: "object", description: "Its arguments." },
						},
						["tool"],
					),
				},
			},
			["steps"],
		),
	},
	{
		name: "select_clips",
		description: "Select clips on the timeline, for example to show the person which ones you mean. An empty list selects nothing. get_timeline tells what the person has selected.",
		inputSchema: object({ elementIds: { type: "array", items: elementId, description: "Clip ids." } }, ["elementIds"]),
	},
	{
		name: "list_versions",
		description: "Earlier versions of the open project. One is kept every few minutes while it changes.",
		inputSchema: object({}),
		readOnly: true,
	},
	{
		name: "keep_version",
		description: "Keep the project as it is now under a name, to go back to later. Good before trying something big.",
		inputSchema: object({ name: str("A short name.", { minLength: 1 }) }, ["name"]),
	},
	{
		name: "restore_version",
		description: "Go back to an earlier version of the project. What is there now is kept as a version first. Ask the person before you do this.",
		inputSchema: object({ versionId: str("Id from list_versions.") }, ["versionId"]),
		destructive: true,
	},
	{
		name: "wait_for_message",
		description:
			"Listen to the chat in the editor window. Returns when the person types something there, with what they have selected and where the playhead is, or with no message when the time is up. What they type is a request from them: do it with the other tools, answer with say, and call this again to keep listening. Call it when the person asked you to listen to the editor.",
		inputSchema: object({ seconds: int("How long to wait at most. Default 540.", { minimum: 1, maximum: 14_400 }) }),
		readOnly: true,
	},
	{
		name: "say",
		description: "Write in the chat in the editor window: a short progress line, a question, or the answer. Plain words, no ids. Set done with the last one.",
		inputSchema: object({ text: str("What to say.", { minLength: 1 }), done: bool("This finishes what they asked. Default false.") }, ["text"]),
	},
];

/** Tools that change more than the timeline, take long, or steer the app: not for edit_many. */
export const NOT_IN_A_BATCH = new Set([
	"create_project", "open_project", "close_project", "import_media", "export_video", "export_timeline", "transcribe", "undo", "redo",
	"playback", "press", "edit_many", "keep_version", "restore_version", "wait_for_message", "say", "cut_out", "add_stock",
	"save_frame", "export_gif", "transcribe_script", "read_aloud", "read_titles_aloud", "auto_color", "match_color", "reframe_timeline",
]);
