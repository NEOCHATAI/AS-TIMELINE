import { useActionHandler } from "@/actions/use-action-handler";
import { attempt } from "@/editing/components/attempt";
import { useEditor } from "@/editor/use-editor";
import { addController, putVideoInsideText, toggleMotionBlur } from "./actions";

export function useCompositingActions(): void {
	const editor = useEditor();
	const selected = () => editor.selection.getSelectedElements();
	useActionHandler("put-video-inside-text", () => attempt(() => putVideoInsideText({ editor, clips: selected() })), undefined);
	useActionHandler("move-together", () => attempt(() => addController({ editor, clipIds: selected().map(({ elementId }) => elementId) })), undefined);
	useActionHandler("toggle-motion-blur", () => attempt(() => toggleMotionBlur({ editor, clips: selected() })), undefined);
}
