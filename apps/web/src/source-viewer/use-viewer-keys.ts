import { useEffect } from "react";
import { useKeybindingsStore } from "@/actions/keybindings-store";
import { useCommittedRef } from "@/hooks/use-committed-ref";
import { isTypableDOMElement } from "@/utils/browser";
import { commandForKey, type ViewerCommand } from "./keys";

/** While the viewer is open the playback keys belong to it. All others keep working on the edit. */
export function useViewerKeys(run: (command: ViewerCommand) => void): void {
	const runRef = useCommittedRef(run);
	useEffect(() => {
		const handleKeyDown = (event: KeyboardEvent) => {
			const { overlayDepth, keybindings, getKeybindingString } = useKeybindingsStore.getState();
			const focused = document.activeElement;
			if (overlayDepth > 0 || (focused instanceof HTMLElement && isTypableDOMElement({ element: focused }))) return;
			// Enter presses the button that has the focus.
			if (event.key === "Enter" && focused instanceof HTMLButtonElement) return;
			const binding = getKeybindingString(event);
			const hasModifier = event.ctrlKey || event.metaKey || event.altKey;
			const key = binding ?? (hasModifier ? "" : (event.key ?? "").toLowerCase());
			const command = commandForKey({ action: binding ? keybindings.get(binding) : undefined, key });
			if (!command) return;
			event.preventDefault();
			event.stopPropagation();
			runRef.current(command);
		};
		// On the window, so it comes before the shortcuts of the edit.
		window.addEventListener("keydown", handleKeyDown, { capture: true });
		return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
	}, [runRef]);
}
