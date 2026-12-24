import { getPersistedKeybindingsState } from "../persisted-state";

// Keys added in v9, written out for the same reason as in v8.
const ADDED: ReadonlyArray<readonly [string, string]> = [
	["alt+1", "workspace-edit"],
	["alt+2", "workspace-color"],
	["alt+3", "workspace-audio"],
	["shift+s", "toggle-scopes"],
];

/** Existing installs get the workspace keys, unless they already use them. */
export function v8ToV9({ state }: { state: unknown }): unknown {
	const v8 = getPersistedKeybindingsState({ state });
	if (!v8) return state;
	const keybindings = { ...v8.keybindings };
	for (const [key, action] of ADDED) {
		if (keybindings[key] === undefined) keybindings[key] = action;
	}
	return { ...v8, keybindings };
}
