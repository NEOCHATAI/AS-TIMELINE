import { describe, expect, test } from "bun:test";
import { getDefaultShortcuts } from "@/actions/definitions";
import { formatShortcut, shortcutForAction } from "@/actions/format-shortcut";
import { isShortcutKey } from "@/actions/keybinding";
import { decodePersistedKeybindingsState, migratePersistedKeybindingsState } from "../persistence";

/** What an untouched install had before J-K-L, the marks and the newer editing tools. */
const DEFAULTS_V10 = {
	space: "toggle-play", k: "toggle-play", l: "seek-forward", j: "seek-backward", right: "frame-step-forward", left: "frame-step-backward",
	"shift+right": "jump-forward", "shift+left": "jump-backward", home: "goto-start", enter: "goto-start", end: "goto-end",
	"ctrl+b": "split", s: "split", "ctrl+shift+b": "split-all", q: "split-left", w: "split-right", delete: "delete-selected", backspace: "delete-selected",
	"shift+delete": "ripple-delete-selected", "shift+backspace": "ripple-delete-selected", "ctrl+x": "cut-selected", "ctrl+c": "copy-selected",
	"ctrl+v": "paste-copied", n: "toggle-snapping", "ctrl+a": "select-all", escape: "cancel-interaction", "ctrl+d": "duplicate-selected",
	"ctrl+z": "undo", "ctrl+shift+z": "redo", "ctrl+y": "redo", up: "previous-cut", down: "next-cut", "ctrl+=": "timeline-zoom-in",
	"ctrl+-": "timeline-zoom-out", "shift+z": "timeline-zoom-fit", m: "toggle-bookmark", p: "toggle-ripple-editing",
	"shift+m": "toggle-elements-muted-selected", v: "toggle-elements-visibility-selected", "ctrl+shift+s": "toggle-source-audio",
	"alt+g": "make-compound", "alt+shift+g": "break-compound", "ctrl+down": "open-compound", "ctrl+up": "leave-compound", "alt+m": "make-multicam",
	f: "toggle-fullscreen-preview", "ctrl+i": "import-media", "ctrl+e": "export-video", "ctrl+s": "save-project", "shift+?": "show-shortcuts",
	"ctrl+/": "show-shortcuts", "alt+1": "workspace-edit", "alt+2": "workspace-color", "alt+3": "workspace-audio", "shift+s": "toggle-scopes",
};

describe("shortcuts", () => {
	test("an install from before keeps its keys and gains the new ones", () => {
		const migrated = migratePersistedKeybindingsState({
			state: { keybindings: { s: "split", m: "toggle-play" }, isCustomized: true },
			fromVersion: 7,
		});
		const decoded = decodePersistedKeybindingsState({ state: migrated });
		expect(decoded?.keybindings.get("ctrl+b")).toBe("split");
		expect(decoded?.keybindings.get("s")).toBe("split");
		expect(decoded?.keybindings.get("ctrl+-")).toBe("timeline-zoom-out");
		// A key the person had already chosen is left alone.
		expect(decoded?.keybindings.get("m")).toBe("toggle-play");
	});

	test("an install that kept the keys of version 10 ends up with today's", () => {
		const migrated = migratePersistedKeybindingsState({ state: { keybindings: DEFAULTS_V10, isCustomized: false }, fromVersion: 10 });
		const decoded = decodePersistedKeybindingsState({ state: migrated });
		const sorted = (keys: Iterable<readonly [string, string]> = []) => [...keys].map(([key, action]) => `${key} ${action}`).toSorted();
		expect(sorted(decoded?.keybindings)).toEqual(sorted(getDefaultShortcuts()));
	});

	test("every default key is valid and used once", () => {
		const defaults = getDefaultShortcuts();
		for (const key of defaults.keys()) expect(isShortcutKey(key)).toBe(true);
		expect(defaults.get("ctrl+b")).toBe("split");
	});

	test("labels read like keys on a keyboard", () => {
		expect(formatShortcut("ctrl+shift+b")).toBe("Ctrl+Shift+B");
		expect(formatShortcut("ctrl+-")).toBe("Ctrl+−");
		expect(shortcutForAction({ action: "split", keybindings: getDefaultShortcuts() })).toBe("Ctrl+B");
		expect(shortcutForAction({ action: "split", keybindings: new Map([["s", "split"]]) })).toBe("S");
	});
});
