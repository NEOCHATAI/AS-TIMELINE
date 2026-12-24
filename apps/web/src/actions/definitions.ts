import type { ShortcutKey } from "@/actions/keybinding";
import type { TActionWithOptionalArgs } from "./types";

export type TActionCategory =
	| "playback"
	| "navigation"
	| "editing"
	| "selection"
	| "history"
	| "timeline"
	| "controls"
	| "assets";

export interface TActionBaseDefinition {
	description: string;
	category: TActionCategory;
	args?: Record<string, unknown>;
}

export interface TActionDefinition extends TActionBaseDefinition {
	defaultShortcuts?: readonly ShortcutKey[];
}

export const ACTIONS = {
	"toggle-play": {
		description: "Play/Pause",
		category: "playback",
	},
	"stop-playback": {
		description: "Stop playback",
		category: "playback",
	},
	"shuttle-forward": {
		description: "Play, faster with every press",
		category: "playback",
	},
	"shuttle-backward": {
		description: "Play backwards, faster with every press",
		category: "playback",
	},
	"shuttle-stop": {
		description: "Pause (hold it with J or L to go one frame)",
		category: "playback",
	},
	"toggle-loop": {
		description: "Repeat the marked part",
		category: "playback",
	},
	"mark-in": {
		description: "Mark where a part starts",
		category: "timeline",
	},
	"mark-out": {
		description: "Mark where a part ends",
		category: "timeline",
	},
	"clear-marks": {
		description: "Clear the marks",
		category: "timeline",
	},
	"lift-marked": {
		description: "Delete the marked part, leave the gap",
		category: "editing",
	},
	"extract-marked": {
		description: "Delete the marked part, close the gap",
		category: "editing",
	},
	"open-script": {
		description: "Edit by text",
		category: "navigation",
	},
	"open-read-aloud": {
		description: "Read text aloud",
		category: "navigation",
	},
	"cut-filler-words": {
		description: "Cut filler words",
		category: "editing",
	},
	"seek-forward": {
		description: "Seek forward 1 second",
		category: "playback",
		args: { seconds: "number" },
	},
	"seek-backward": {
		description: "Seek backward 1 second",
		category: "playback",
		args: { seconds: "number" },
	},
	"frame-step-forward": {
		description: "Frame step forward",
		category: "navigation",
	},
	"frame-step-backward": {
		description: "Frame step backward",
		category: "navigation",
	},
	"jump-forward": {
		description: "Jump forward 5 seconds",
		category: "navigation",
		args: { seconds: "number" },
	},
	"jump-backward": {
		description: "Jump backward 5 seconds",
		category: "navigation",
		args: { seconds: "number" },
	},
	"goto-start": {
		description: "Go to timeline start",
		category: "navigation",
	},
	"goto-end": {
		description: "Go to timeline end",
		category: "navigation",
	},
	split: {
		description: "Split at playhead",
		category: "editing",
	},
	"split-all": {
		description: "Split every track at playhead",
		category: "editing",
	},
	"split-left": {
		description: "Delete left of playhead",
		category: "editing",
	},
	"split-right": {
		description: "Delete right of playhead",
		category: "editing",
	},
	"cut-selected": {
		description: "Cut",
		category: "editing",
	},
	"ripple-delete-selected": {
		description: "Delete and close the gap",
		category: "editing",
	},
	"delete-selected": {
		description: "Delete",
		category: "editing",
	},
	"copy-selected": {
		description: "Copy",
		category: "editing",
	},
	"paste-copied": {
		description: "Paste at playhead",
		category: "editing",
	},
	"toggle-snapping": {
		description: "Snapping on or off",
		category: "editing",
	},
	"toggle-ripple-editing": {
		description: "Ripple editing on or off",
		category: "editing",
	},
	"freeze-frame": {
		description: "Freeze frame at playhead",
		category: "editing",
	},
	"paste-settings": {
		description: "Paste settings",
		category: "editing",
	},
	"choose-paste-settings": {
		description: "Choose settings to paste",
		category: "editing",
	},
	"link-clips": {
		description: "Link clips",
		category: "editing",
	},
	"unlink-clips": {
		description: "Unlink clips",
		category: "editing",
	},
	"select-after-playhead": {
		description: "Select every clip after the playhead",
		category: "selection",
	},
	"select-after-playhead-track": {
		description: "Select clips after the playhead on this track",
		category: "selection",
	},
	"nudge-left": {
		description: "Move clips 1 frame earlier",
		category: "editing",
	},
	"nudge-right": {
		description: "Move clips 1 frame later",
		category: "editing",
	},
	"nudge-left-more": {
		description: "Move clips 10 frames earlier",
		category: "editing",
	},
	"nudge-right-more": {
		description: "Move clips 10 frames later",
		category: "editing",
	},
	"close-gaps": {
		description: "Close the gaps on this track",
		category: "editing",
	},
	"put-video-inside-text": {
		description: "Put the video inside the text",
		category: "editing",
	},
	"move-together": {
		description: "Move the selected clips together",
		category: "editing",
	},
	"toggle-motion-blur": {
		description: "Motion blur on or off",
		category: "editing",
	},
	"auto-color": {
		description: "Set the color automatically",
		category: "editing",
	},
	"grade-same-file": {
		description: "Same grade on all clips from this file",
		category: "editing",
	},
	"reframe-vertical": {
		description: "Make a 9:16 copy of this timeline",
		category: "editing",
	},
	"make-compound": {
		description: "Make compound clip",
		category: "editing",
	},
	"break-compound": {
		description: "Break compound clip apart",
		category: "editing",
	},
	"open-compound": {
		description: "Open compound clip",
		category: "navigation",
	},
	"leave-compound": {
		description: "Back out of compound clip",
		category: "navigation",
	},
	"make-multicam": {
		description: "Make multicam clip",
		category: "editing",
	},
	"toggle-source-audio": {
		description: "Separate or restore audio",
		category: "editing",
	},
	"select-all": {
		description: "Select all",
		category: "selection",
	},
	"cancel-interaction": {
		description: "Cancel",
		category: "controls",
	},
	"deselect-all": {
		description: "Deselect",
		category: "selection",
	},
	"duplicate-selected": {
		description: "Duplicate",
		category: "selection",
	},
	"toggle-elements-muted-selected": {
		description: "Mute or unmute",
		category: "selection",
	},
	"toggle-elements-visibility-selected": {
		description: "Show or hide",
		category: "selection",
	},
	"toggle-bookmark": {
		description: "Add or remove marker",
		category: "timeline",
	},
	"previous-cut": {
		description: "Jump to previous cut",
		category: "navigation",
	},
	"next-cut": {
		description: "Jump to next cut",
		category: "navigation",
	},
	"timeline-zoom-in": {
		description: "Zoom timeline in",
		category: "timeline",
	},
	"timeline-zoom-out": {
		description: "Zoom timeline out",
		category: "timeline",
	},
	"timeline-zoom-fit": {
		description: "Fit whole video in timeline",
		category: "timeline",
	},
	"toggle-fullscreen-preview": {
		description: "Full screen preview",
		category: "controls",
	},
	"import-media": {
		description: "Import media",
		category: "assets",
	},
	"export-video": {
		description: "Export video",
		category: "controls",
	},
	"save-project": {
		description: "Save now",
		category: "controls",
	},
	"show-shortcuts": {
		description: "Show keyboard shortcuts",
		category: "controls",
	},
	"toggle-assistant": {
		description: "Open or close the AI chat",
		category: "controls",
	},
	"workspace-edit": {
		description: "Edit workspace",
		category: "controls",
	},
	"workspace-color": {
		description: "Color workspace",
		category: "controls",
	},
	"workspace-audio": {
		description: "Audio workspace",
		category: "controls",
	},
	"toggle-scopes": {
		description: "Show or hide scopes",
		category: "controls",
	},
	undo: {
		description: "Undo",
		category: "history",
	},
	redo: {
		description: "Redo",
		category: "history",
	},
	"remove-media-asset": {
		description: "Remove media asset",
		category: "assets",
		args: { projectId: "string", assetId: "string" },
	},
	"remove-media-assets": {
		description: "Remove media assets",
		category: "assets",
		args: { projectId: "string", assetIds: "string[]" },
	},
} as const satisfies Record<string, TActionBaseDefinition>;

export type TAction = keyof typeof ACTIONS;

const ACTIONS_REQUIRING_ARGS: ReadonlySet<string> = new Set([
	"remove-media-asset",
	"remove-media-assets",
]);

export function isActionWithOptionalArgs(
	value: string,
): value is TActionWithOptionalArgs {
	return Object.hasOwn(ACTIONS, value) && !ACTIONS_REQUIRING_ARGS.has(value);
}

const ACTION_DEFAULT_SHORTCUTS = [
	["toggle-play", ["space"]],
	["shuttle-backward", ["j"]],
	["shuttle-stop", ["k"]],
	["shuttle-forward", ["l"]],
	["mark-in", ["i"]],
	["mark-out", ["o"]],
	["clear-marks", ["alt+x"]],
	["frame-step-forward", ["right"]],
	["frame-step-backward", ["left"]],
	["jump-forward", ["shift+right"]],
	["jump-backward", ["shift+left"]],
	["goto-start", ["home", "enter"]],
	["goto-end", ["end"]],
	["split", ["ctrl+b", "s"]],
	["split-all", ["ctrl+shift+b"]],
	["split-left", ["q"]],
	["split-right", ["w"]],
	["delete-selected", ["delete", "backspace"]],
	["ripple-delete-selected", ["shift+delete", "shift+backspace"]],
	["cut-selected", ["ctrl+x"]],
	["copy-selected", ["ctrl+c"]],
	["paste-copied", ["ctrl+v"]],
	["toggle-snapping", ["n"]],
	["select-all", ["ctrl+a"]],
	["cancel-interaction", ["escape"]],
	["duplicate-selected", ["ctrl+d"]],
	["undo", ["ctrl+z"]],
	["redo", ["ctrl+shift+z", "ctrl+y"]],
	["previous-cut", ["up"]],
	["next-cut", ["down"]],
	["timeline-zoom-in", ["ctrl+="]],
	["timeline-zoom-out", ["ctrl+-"]],
	["timeline-zoom-fit", ["shift+z"]],
	["toggle-bookmark", ["m"]],
	["toggle-ripple-editing", ["p"]],
	["toggle-elements-muted-selected", ["shift+m"]],
	["toggle-elements-visibility-selected", ["v"]],
	["toggle-source-audio", ["ctrl+shift+s"]],
	["freeze-frame", ["shift+f"]],
	["paste-settings", ["ctrl+alt+v"]],
	["link-clips", ["ctrl+l"]],
	["unlink-clips", ["ctrl+shift+l"]],
	["select-after-playhead", ["a"]],
	["select-after-playhead-track", ["shift+a"]],
	["nudge-left", ["alt+left"]],
	["nudge-right", ["alt+right"]],
	["nudge-left-more", ["alt+shift+left"]],
	["nudge-right-more", ["alt+shift+right"]],
	["make-compound", ["alt+g"]],
	["break-compound", ["alt+shift+g"]],
	["open-compound", ["ctrl+down"]],
	["leave-compound", ["ctrl+up"]],
	["make-multicam", ["alt+m"]],
	["toggle-fullscreen-preview", ["f"]],
	["import-media", ["ctrl+i"]],
	["export-video", ["ctrl+e"]],
	["save-project", ["ctrl+s"]],
	["show-shortcuts", ["shift+?", "ctrl+/"]],
	["toggle-assistant", ["alt+a"]],
	["open-script", ["alt+s"]],
	["workspace-edit", ["alt+1"]],
	["workspace-color", ["alt+2"]],
	["workspace-audio", ["alt+3"]],
	["toggle-scopes", ["shift+s"]],
] as const satisfies ReadonlyArray<
	readonly [TActionWithOptionalArgs, readonly ShortcutKey[]]
>;

const ACTION_DEFAULT_SHORTCUTS_BY_ACTION = new Map<
	TAction,
	readonly ShortcutKey[]
>(ACTION_DEFAULT_SHORTCUTS);

export function getActionDefinition({
	action,
}: {
	action: TAction;
}): TActionDefinition {
	return {
		...ACTIONS[action],
		defaultShortcuts: ACTION_DEFAULT_SHORTCUTS_BY_ACTION.get(action),
	};
}

export function getDefaultShortcuts(): Map<
	ShortcutKey,
	TActionWithOptionalArgs
> {
	const shortcuts = new Map<ShortcutKey, TActionWithOptionalArgs>();

	for (const [action, defaultShortcuts] of ACTION_DEFAULT_SHORTCUTS) {
		for (const shortcut of defaultShortcuts) {
			shortcuts.set(shortcut, action);
		}
	}

	return shortcuts;
}
