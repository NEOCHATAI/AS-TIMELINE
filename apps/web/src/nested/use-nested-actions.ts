"use client";

import { toast } from "sonner";
import { useActionHandler } from "@/actions/use-action-handler";
import { runTool } from "@/audio-fx/components/run-tool";
import { usePropertiesStore } from "@/components/editor/panels/properties/stores/properties-store";
import { useEditor } from "@/editor/use-editor";
import { breakCompound, goBack, makeCompound, makeMulticam, openClip } from "./actions";

const hint = (message: string) => toast(message, { id: "shortcut-hint", duration: 1800 });

const attempt = (action: () => void) => {
	try {
		action();
	} catch (error) {
		hint(error instanceof Error ? error.message : "That didn't work.");
	}
};

/** The shortcuts and menu items for clips made of clips. */
export function useNestedActions(): void {
	const editor = useEditor();
	const selected = () => editor.selection.getSelectedElements();

	useActionHandler("make-compound", () => attempt(() => void makeCompound({ editor, clips: selected() })), undefined);
	useActionHandler(
		"break-compound",
		() =>
			attempt(() => {
				const [clip] = selected();
				if (!clip) return hint("Select a compound clip first");
				const { hadLook } = breakCompound({ editor, clip });
				if (hadLook) hint("The effects and masks on the compound clip itself are gone. Undo brings them back.");
			}),
		undefined,
	);
	useActionHandler(
		"open-compound",
		() => {
			const [clip] = selected();
			if (!clip || !openClip({ editor, clip })) hint("Select a compound or multicam clip first");
		},
		undefined,
	);
	useActionHandler(
		"leave-compound",
		() => {
			if (!goBack({ editor })) hint("This timeline isn't inside a clip");
		},
		undefined,
	);
	useActionHandler(
		"make-multicam",
		() => {
			const clips = selected();
			if (clips.length < 2) return hint("Select the clips from all cameras first");
			void runTool({
				working: "Lining the cameras up by their sound…",
				run: async (onProgress) => {
					const { unmatched } = await makeMulticam({ editor, clips, onProgress });
					usePropertiesStore.getState().setActiveTab({ elementType: "video", tabId: "angles" });
					if (unmatched.length === 0) return "Multicam clip ready. Play it and click the cameras to cut.";
					return `Multicam clip ready, but the sound of ${unmatched.join(" and ")} didn't match. Open the clip to line ${unmatched.length === 1 ? "it" : "them"} up by hand.`;
				},
			});
		},
		undefined,
	);
}
