import { type DragEvent, useState } from "react";
import type { EditorCore } from "@/core";
import { useEditor } from "@/editor/use-editor";
import { attempt } from "@/playback/attempt";
import { moveToMediaFolder } from "./actions";

/** The file of the library that is being dragged, if one is. */
function draggedAsset(editor: EditorCore): string | null {
	const dragged = editor.timeline.dragSource.getActive();
	if (dragged?.type !== "media") return null;
	return editor.media.getAssets().some(({ id }) => id === dragged.id) ? dragged.id : null;
}

/** Lets files of the library be dropped on a folder, or on "All media" to take them out. */
export function useFolderDrop({ folderId, getSelected }: { folderId: string | null; getSelected: () => readonly string[] }) {
	const editor = useEditor();
	const [isOver, setIsOver] = useState(false);

	return {
		isOver,
		dropProps: {
			onDragOver: (event: DragEvent) => {
				if (draggedAsset(editor) === null) return;
				event.preventDefault();
				event.dataTransfer.dropEffect = "copy";
				setIsOver(true);
			},
			onDragLeave: (event: DragEvent) => {
				if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setIsOver(false);
			},
			onDrop: (event: DragEvent) => {
				setIsOver(false);
				const id = draggedAsset(editor);
				if (id === null) return;
				event.preventDefault();
				event.stopPropagation();
				const selected = getSelected();
				const assetIds = selected.includes(id) ? selected : [id];
				// The dragged tile goes away with the move, and then nobody hears that the drag is over.
				editor.timeline.dragSource.end();
				setTimeout(() => attempt(() => moveToMediaFolder({ editor, assetIds, folderId })));
			},
		},
	};
}
