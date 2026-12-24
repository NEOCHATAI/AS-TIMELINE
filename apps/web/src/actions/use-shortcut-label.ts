import type { TAction } from "@/actions/definitions";
import { shortcutForAction } from "@/actions/format-shortcut";
import { useKeybindingsStore } from "@/actions/keybindings-store";

export function useShortcutLabel(action: TAction | undefined): string {
	return useKeybindingsStore((state) =>
		action ? shortcutForAction({ action, keybindings: state.keybindings }) : "",
	);
}
