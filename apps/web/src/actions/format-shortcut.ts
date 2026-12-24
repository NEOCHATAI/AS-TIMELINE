import { getActionDefinition, type TAction } from "@/actions/definitions";
import type { ShortcutKey } from "@/actions/keybinding";

const KEY_LABELS: Record<string, string> = {
	ctrl: "Ctrl",
	alt: "Alt",
	shift: "Shift",
	left: "←",
	right: "→",
	up: "↑",
	down: "↓",
	space: "Space",
	home: "Home",
	end: "End",
	enter: "Enter",
	escape: "Esc",
	delete: "Del",
	backspace: "Backspace",
	"=": "+",
	"-": "−",
};

/** "ctrl+shift+b" → ["Ctrl", "Shift", "B"] */
export function shortcutParts(shortcut: string): string[] {
	return shortcut.split("+").map((part) => KEY_LABELS[part] ?? part.toUpperCase());
}

export function formatShortcut(shortcut: string): string {
	return shortcutParts(shortcut).join("+");
}

/** The key to show for an action: its usual one if still bound, else whatever is. */
export function shortcutForAction({
	action,
	keybindings,
}: {
	action: TAction;
	keybindings: ReadonlyMap<ShortcutKey, TAction>;
}): string {
	const bound = [...keybindings].filter(([, mapped]) => mapped === action).map(([key]) => key);
	const usual = getActionDefinition({ action }).defaultShortcuts?.find((key) => bound.includes(key));
	const shortcut = usual ?? bound[0];
	return shortcut ? formatShortcut(shortcut) : "";
}
