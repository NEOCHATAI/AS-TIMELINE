import { useEffect } from "react";
import { toast } from "sonner";
import { useActionHandler } from "@/actions/use-action-handler";
import { useAssetsPanelStore } from "@/components/editor/panels/assets/assets-panel-store";
import type { EditorCore } from "@/core";
import { useEditor } from "@/editor/use-editor";
import { addMediaFiles, IMPORT_ACCEPT, importWithMessages } from "./import-files";

async function importEverything({ editor, files }: { editor: EditorCore; files: File[] }) {
	try {
		const media = await importWithMessages({ editor, files });
		if (media.length === 0) return;
		useAssetsPanelStore.getState().setActiveTab("media");
		await addMediaFiles({ editor, files: media });
	} catch (error) {
		console.error("Error importing files:", error);
		toast.error("Could not import those files");
	}
}

/** Ctrl+I, and files dropped anywhere a panel doesn't take them itself. */
export function useImportMediaAction() {
	const editor = useEditor();

	useActionHandler(
		"import-media",
		() => {
			const input = document.createElement("input");
			input.type = "file";
			input.accept = IMPORT_ACCEPT;
			input.multiple = true;
			input.onchange = () => {
				const files = Array.from(input.files ?? []);
				if (files.length > 0) void importEverything({ editor, files });
			};
			input.click();
		},
		undefined,
	);

	useEffect(() => {
		const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
		const allow = (event: DragEvent) => {
			if (hasFiles(event)) event.preventDefault();
		};
		const drop = (event: DragEvent) => {
			// Panels that place files themselves have already said so.
			if (event.defaultPrevented || !hasFiles(event)) return;
			event.preventDefault();
			void importEverything({ editor, files: Array.from(event.dataTransfer?.files ?? []) });
		};
		window.addEventListener("dragover", allow);
		window.addEventListener("drop", drop);
		return () => {
			window.removeEventListener("dragover", allow);
			window.removeEventListener("drop", drop);
		};
	}, [editor]);
}
