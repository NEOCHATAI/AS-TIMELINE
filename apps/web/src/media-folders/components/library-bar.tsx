import { ArrowLeft01Icon, FolderAddIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useEditor } from "@/editor/use-editor";
import { attempt } from "@/playback/attempt";
import { cn } from "@/utils/ui";
import { createMediaFolder } from "../actions";
import type { MediaFolder } from "../folders";
import { useMediaFolderView } from "../store";
import { useFolderDrop } from "../use-folder-drop";

/** Search and "New folder", and the way back out of an open folder. */
export function LibraryBar({ open, getSelected }: { open: MediaFolder | null; getSelected: () => readonly string[] }) {
	const editor = useEditor();
	const query = useMediaFolderView((state) => state.query);

	const addFolder = () =>
		attempt(() => {
			const id = createMediaFolder({ editor });
			useMediaFolderView.setState({ folderId: null, query: "", renamingId: id });
		});

	return (
		<div className="flex flex-col gap-1.5 pb-2.5">
			<div className="flex items-center gap-1.5">
				<Input
					type="search"
					size="xs"
					containerClassName="min-w-0 flex-1"
					placeholder="Search media"
					aria-label="Search media"
					value={query}
					onChange={(event) => useMediaFolderView.setState({ query: event.target.value })}
				/>
				<Button variant="ghost" size="icon" onClick={addFolder} title="New folder" aria-label="New folder">
					<HugeiconsIcon icon={FolderAddIcon} />
				</Button>
			</div>
			{open && query.trim() === "" && <OpenFolder folder={open} getSelected={getSelected} />}
		</div>
	);
}

function OpenFolder({ folder, getSelected }: { folder: MediaFolder; getSelected: () => readonly string[] }) {
	const { isOver, dropProps } = useFolderDrop({ folderId: null, getSelected });
	return (
		<div className="flex min-w-0 items-center gap-1 text-xs">
			<button
				type="button"
				onClick={() => useMediaFolderView.setState({ folderId: null })}
				title="Back to all media. Drop files here to take them out of the folder."
				className={cn(
					"text-primary hover:bg-accent flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-1",
					isOver && "ring-primary bg-primary/12 ring-[1.5px]",
				)}
				{...dropProps}
			>
				<HugeiconsIcon icon={ArrowLeft01Icon} className="size-3.5" />
				All media
			</button>
			<span className="text-muted-foreground" aria-hidden="true">
				/
			</span>
			<span className="truncate font-medium" title={folder.name}>
				{folder.name}
			</span>
		</div>
	);
}
