"use client";

import { useMemo } from "react";
import {
	ACTIONS,
	getActionDefinition,
	isActionWithOptionalArgs,
	type TActionWithOptionalArgs,
} from "@/actions";
import type { ShortcutKey } from "@/actions/keybinding";
import { useKeybindingsStore } from "@/actions/keybindings-store";

export interface KeyboardShortcut {
	action: TActionWithOptionalArgs;
	description: string;
	group: string;
	keys: ShortcutKey[];
}

// In the order people look for them.
const GROUPS: Array<{ title: string; categories: string[] }> = [
	{ title: "Cut and edit", categories: ["editing", "history"] },
	{ title: "Play and move", categories: ["playback", "navigation"] },
	{ title: "Timeline", categories: ["timeline"] },
	{ title: "Selected clips", categories: ["selection"] },
	{ title: "Project", categories: ["controls", "assets"] },
];

/** An older install lists its keys in the order they were added; show the usual one first. */
function usualFirst(action: TActionWithOptionalArgs, keys: ShortcutKey[]): ShortcutKey[] {
	const usual = getActionDefinition({ action }).defaultShortcuts ?? [];
	const rank = (key: ShortcutKey) => (usual.includes(key) ? usual.indexOf(key) : usual.length);
	return keys.toSorted((a, b) => rank(a) - rank(b));
}

/** Every action that can have a key, including ones that have none yet. */
export function useKeyboardShortcutsHelp() {
	const keybindings = useKeybindingsStore((state) => state.keybindings);

	const groups = useMemo(() => {
		const keys = new Map<string, ShortcutKey[]>();
		for (const [key, action] of keybindings) {
			keys.set(action, [...(keys.get(action) ?? []), key]);
		}

		return GROUPS.map(({ title, categories }) => ({
			title,
			shortcuts: categories.flatMap((category) =>
				Object.keys(ACTIONS)
					.filter(isActionWithOptionalArgs)
					.filter((action) => ACTIONS[action].category === category)
					.map(
						(action): KeyboardShortcut => ({
							action,
							description: ACTIONS[action].description,
							group: title,
							keys: usualFirst(action, keys.get(action) ?? []),
						}),
					),
			),
		}));
	}, [keybindings]);

	return { groups };
}
