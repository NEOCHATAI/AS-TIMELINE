import { getPersistedKeybindingsState } from "../persisted-state";

// Key, what it did, what it does now. Written out for the same reason as in v8.
const CHANGED: ReadonlyArray<readonly [string, string, string]> = [
	["k", "toggle-play", "shuttle-stop"],
	["l", "seek-forward", "shuttle-forward"],
	["j", "seek-backward", "shuttle-backward"],
];
const ADDED: ReadonlyArray<readonly [string, string]> = [
	["alt+a", "toggle-assistant"],
	["alt+s", "open-script"],
	["i", "mark-in"],
	["o", "mark-out"],
	["alt+x", "clear-marks"],
	["shift+f", "freeze-frame"],
	["ctrl+alt+v", "paste-settings"],
	["ctrl+l", "link-clips"],
	["ctrl+shift+l", "unlink-clips"],
	["a", "select-after-playhead"],
	["shift+a", "select-after-playhead-track"],
	["alt+left", "nudge-left"],
	["alt+right", "nudge-right"],
	["alt+shift+left", "nudge-left-more"],
	["alt+shift+right", "nudge-right-more"],
];

/** Existing installs get J, K and L, the marks and the new editing keys, unless those keys were given another job. */
export function v10ToV11({ state }: { state: unknown }): unknown {
	const v10 = getPersistedKeybindingsState({ state });
	if (!v10) return state;
	const keybindings = { ...v10.keybindings };
	for (const [key, before, now] of CHANGED) {
		if (keybindings[key] === before) keybindings[key] = now;
	}
	for (const [key, action] of ADDED) {
		if (keybindings[key] === undefined) keybindings[key] = action;
	}
	return { ...v10, keybindings };
}
