import { getPersistedKeybindingsState } from "../persisted-state";

// Keys added in v8. Written out here rather than read from the defaults, so this
// step keeps meaning the same thing when the defaults change again.
const ADDED: ReadonlyArray<readonly [string, string]> = [
	["ctrl+b", "split"],
	["ctrl+shift+b", "split-all"],
	["shift+delete", "ripple-delete-selected"],
	["shift+backspace", "ripple-delete-selected"],
	["ctrl+x", "cut-selected"],
	["up", "previous-cut"],
	["down", "next-cut"],
	["ctrl+=", "timeline-zoom-in"],
	["ctrl+-", "timeline-zoom-out"],
	["shift+z", "timeline-zoom-fit"],
	["m", "toggle-bookmark"],
	["p", "toggle-ripple-editing"],
	["shift+m", "toggle-elements-muted-selected"],
	["v", "toggle-elements-visibility-selected"],
	["ctrl+shift+s", "toggle-source-audio"],
	["f", "toggle-fullscreen-preview"],
	["ctrl+i", "import-media"],
	["ctrl+e", "export-video"],
	["ctrl+s", "save-project"],
	["shift+?", "show-shortcuts"],
	["ctrl+/", "show-shortcuts"],
];

/** Give existing installs the new shortcuts without taking over a key already in use. */
export function v7ToV8({ state }: { state: unknown }): unknown {
	const v7 = getPersistedKeybindingsState({ state });
	if (!v7) return state;
	const keybindings = { ...v7.keybindings };

	for (const [key, action] of ADDED) {
		if (keybindings[key] === undefined) keybindings[key] = action;
	}

	return { ...v7, keybindings };
}
