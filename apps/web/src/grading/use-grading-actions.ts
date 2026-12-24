import { toast } from "sonner";
import { useActionHandler } from "@/actions/use-action-handler";
import { attempt } from "@/editing/components/attempt";
import { useEditor } from "@/editor/use-editor";
import { startReframe } from "@/reframe/run";
import { gradeSameSource } from "./actions";
import { startAutoColor } from "./run";

export function useGradingActions(): void {
	const editor = useEditor();
	useActionHandler("auto-color", () => void startAutoColor(editor), undefined);
	useActionHandler(
		"grade-same-file",
		() =>
			attempt(() => {
				const [from] = editor.selection.getSelectedElements();
				if (!from) throw new Error("Select a clip first.");
				const count = gradeSameSource({ editor, from });
				toast.success(`Grade copied to ${count} ${count === 1 ? "clip" : "clips"}.`);
			}),
		undefined,
	);
	useActionHandler("reframe-vertical", () => void startReframe({ editor, shape: "9:16" }), undefined);
}
