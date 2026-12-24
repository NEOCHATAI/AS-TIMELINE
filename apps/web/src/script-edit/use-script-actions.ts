import { toast } from "sonner";
import { useActionHandler } from "@/actions/use-action-handler";
import { useAssetsPanelStore } from "@/components/editor/panels/assets/assets-panel-store";
import { useEditor } from "@/editor/use-editor";
import { attempt } from "@/playback/attempt";
import { cutFillers } from "./actions";

/** The commands for editing by text and for reading aloud. */
export function useScriptActions(): void {
	const editor = useEditor();
	useActionHandler("open-script", () => useAssetsPanelStore.getState().setActiveTab("script"), undefined);
	useActionHandler("open-read-aloud", () => useAssetsPanelStore.getState().setActiveTab("speech"), undefined);
	useActionHandler(
		"cut-filler-words",
		() =>
			attempt(() => {
				const { fillers, seconds } = cutFillers({ editor });
				toast.success(`Cut ${fillers} filler ${fillers === 1 ? "word" : "words"}, ${seconds.toFixed(1)} s.`);
			}),
		undefined,
	);
}
