import { useActionHandler } from "@/actions/use-action-handler";
import { useEditor } from "@/editor/use-editor";
import { closeGaps, freezeFrame, linkClips, nudgeClips, pasteSettings, selectAfterPlayhead, unlinkClips } from "./actions";
import { attempt } from "./components/attempt";
import { openPasteSettings } from "./components/paste-settings-dialog";

/** The keys for freeze frames, settings, links, nudging and gaps. */
export function useEditingActions(): void {
	const editor = useEditor();
	/** The track of the first selected clip, or else the main one. */
	const trackId = () => editor.selection.getSelectedElements()[0]?.trackId ?? editor.scenes.getActiveScene().tracks.main.id;
	useActionHandler("freeze-frame", () => attempt(() => freezeFrame({ editor })), undefined);
	useActionHandler("paste-settings", () => attempt(() => pasteSettings({ editor })), undefined);
	useActionHandler("choose-paste-settings", () => attempt(() => openPasteSettings({ editor })), undefined);
	useActionHandler("link-clips", () => attempt(() => linkClips({ editor })), undefined);
	useActionHandler("unlink-clips", () => attempt(() => unlinkClips({ editor })), undefined);
	useActionHandler("select-after-playhead", () => attempt(() => selectAfterPlayhead({ editor })), undefined);
	useActionHandler("select-after-playhead-track", () => attempt(() => selectAfterPlayhead({ editor, trackId: trackId() })), undefined);
	useActionHandler("nudge-left", () => attempt(() => nudgeClips({ editor, frames: -1 })), undefined);
	useActionHandler("nudge-right", () => attempt(() => nudgeClips({ editor, frames: 1 })), undefined);
	useActionHandler("nudge-left-more", () => attempt(() => nudgeClips({ editor, frames: -10 })), undefined);
	useActionHandler("nudge-right-more", () => attempt(() => nudgeClips({ editor, frames: 10 })), undefined);
	useActionHandler("close-gaps", () => attempt(() => closeGaps({ editor, trackId: trackId() })), undefined);
}
