import {
	ContextMenuItem,
	ContextMenuSeparator,
	ContextMenuSub,
	ContextMenuSubContent,
	ContextMenuSubTrigger,
} from "@/components/ui/context-menu";
import { useEditor } from "@/editor/use-editor";
import { attempt } from "@/playback/attempt";
import { createMediaFolder, getMediaFolders, moveToMediaFolder } from "../actions";
import { folderOf } from "../folders";
import { useMediaFolderView } from "../store";

/** The same as dragging files onto a folder, for the menu of a file. */
export function MoveToFolderMenu({ assetIds }: { assetIds: readonly string[] }) {
	const editor = useEditor();
	const folders = useEditor((e) => getMediaFolders({ editor: e }));
	const isInside = assetIds.some((assetId) => folderOf({ folders, assetId }) !== null);
	const move = (folderId: string | null) => attempt(() => moveToMediaFolder({ editor, assetIds, folderId }));

	const moveToNew = () =>
		attempt(() => {
			const id = createMediaFolder({ editor, assetIds });
			useMediaFolderView.setState({ folderId: null, query: "", renamingId: id });
		});

	return (
		<ContextMenuSub>
			<ContextMenuSubTrigger>Move to folder</ContextMenuSubTrigger>
			<ContextMenuSubContent>
				{folders.map(({ id, name }) => (
					<ContextMenuItem key={id} onClick={() => move(id)}>
						<span className="max-w-48 truncate">{name}</span>
					</ContextMenuItem>
				))}
				{folders.length > 0 && <ContextMenuSeparator />}
				<ContextMenuItem onClick={moveToNew}>New folder</ContextMenuItem>
				{isInside && <ContextMenuItem onClick={() => move(null)}>Take out of the folder</ContextMenuItem>}
			</ContextMenuSubContent>
		</ContextMenuSub>
	);
}
