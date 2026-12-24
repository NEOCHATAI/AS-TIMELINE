import { getPersistedKeybindingsState } from "../persisted-state";

// Keys added in v10, written out for the same reason as in v8.
const ADDED: ReadonlyArray<readonly [string, string]> = [
	["alt+g", "make-compound"],
	["alt+shift+g", "break-compound"],
	["ctrl+down", "open-compound"],
	["ctrl+up", "leave-compound"],
	["alt+m", "make-multicam"],
];

/** Existing installs get the keys for clips made of clips, unless they already use them. */
export function v9ToV10({ state }: { state: unknown }): unknown {
	const v9 = getPersistedKeybindingsState({ state });
	if (!v9) return state;
	const keybindings = { ...v9.keybindings };
	for (const [key, action] of ADDED) {
		if (keybindings[key] === undefined) keybindings[key] = action;
	}
	return { ...v9, keybindings };
}
