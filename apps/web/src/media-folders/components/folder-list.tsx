import { Folder01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useEffect, useRef, useState } from "react";
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Input } from "@/components/ui/input";
import { useEditor } from "@/editor/use-editor";
import { attempt } from "@/playback/attempt";
import { cn } from "@/utils/ui";
import { deleteMediaFolder, renameMediaFolder } from "../actions";
import type { MediaFolder } from "../folders";
import { useMediaFolderView } from "../store";
import { useFolderDrop } from "../use-folder-drop";

export function FolderList({
	folders,
	countIn,
	isGrid,
	getSelected,
}: {
	folders: readonly MediaFolder[];
	countIn: (folder: MediaFolder) => number;
	isGrid: boolean;
	getSelected: () => readonly string[];
}) {
	if (folders.length === 0) return null;
	return (
		<ul
			aria-label="Folders"
			className={cn("pb-3", isGrid ? "grid gap-4" : "flex flex-col gap-1.5")}
			style={isGrid ? { gridTemplateColumns: "repeat(auto-fill, 7rem)" } : undefined}
		>
			{folders.map((folder) => (
				<li key={folder.id}>
					<FolderTile folder={folder} count={countIn(folder)} isGrid={isGrid} getSelected={getSelected} />
				</li>
			))}
		</ul>
	);
}

function FolderTile({
	folder: { id, name },
	count,
	isGrid,
	getSelected,
}: {
	folder: MediaFolder;
	count: number;
	isGrid: boolean;
	getSelected: () => readonly string[];
}) {
	const editor = useEditor();
	const isRenaming = useMediaFolderView((state) => state.renamingId === id);
	const { isOver, dropProps } = useFolderDrop({ folderId: id, getSelected });
	const wantsNewName = useRef(false);
	const icon = <HugeiconsIcon icon={Folder01Icon} className={isGrid ? "size-7" : "size-4"} />;

	return (
		<ContextMenu>
			<ContextMenuTrigger asChild>
				<div
					className={cn(
						"rounded-[11px]",
						isGrid ? "flex w-28 flex-col gap-1" : "flex h-8 items-center gap-3 px-1",
						isOver && "ring-primary bg-primary/12 ring-[1.5px]",
					)}
					{...dropProps}
				>
					{isRenaming ? (
						<>
							<span className={cn("text-primary", isGrid && "bg-accent flex h-[3.95rem] items-center justify-center rounded-[11px]")}>
								{icon}
							</span>
							<NameField id={id} name={name} />
						</>
					) : (
						<button
							type="button"
							onClick={() => useMediaFolderView.setState({ folderId: id })}
							title={`Open ${name}`}
							className={cn(
								"focus-visible:ring-ring w-full cursor-pointer text-left focus-visible:outline-hidden focus-visible:ring-2",
								isGrid ? "flex flex-col gap-1 rounded-[11px]" : "flex items-center gap-3 rounded-md",
							)}
						>
							<span
								className={cn(
									"text-primary shrink-0",
									isGrid && "bg-accent hover:bg-muted flex h-[3.95rem] items-center justify-center rounded-[11px]",
								)}
							>
								{icon}
							</span>
							<span className={cn("flex min-w-0 flex-1 items-baseline gap-1.5", isGrid ? "px-0.5 text-[0.7rem]" : "text-sm")}>
								<span className="truncate">{name}</span>
								<span className="text-muted-foreground tabular text-[0.7rem]">{count}</span>
							</span>
						</button>
					)}
				</div>
			</ContextMenuTrigger>
			<ContextMenuContent
				onCloseAutoFocus={(event) => {
					if (!wantsNewName.current) return;
					wantsNewName.current = false;
					// Only now does the menu let go of the focus, which the name needs.
					event.preventDefault();
					useMediaFolderView.setState({ renamingId: id });
				}}
			>
				<ContextMenuItem onClick={() => useMediaFolderView.setState({ folderId: id })}>Open</ContextMenuItem>
				<ContextMenuItem
					onClick={() => {
						wantsNewName.current = true;
					}}
				>
					Rename
				</ContextMenuItem>
				<ContextMenuItem onClick={() => attempt(() => deleteMediaFolder({ editor, folderId: id }))}>
					Delete folder, keep its files
				</ContextMenuItem>
			</ContextMenuContent>
		</ContextMenu>
	);
}

function NameField({ id, name }: { id: string; name: string }) {
	const editor = useEditor();
	const [value, setValue] = useState(name);
	const ref = useRef<HTMLInputElement>(null);

	useEffect(() => {
		// After a menu that may have been open gave the focus back.
		const timer = setTimeout(() => {
			ref.current?.focus();
			ref.current?.select();
		});
		return () => clearTimeout(timer);
	}, []);

	const finish = () => {
		useMediaFolderView.setState({ renamingId: null });
		// An emptied name means "never mind".
		if (value.trim() !== "") attempt(() => renameMediaFolder({ editor, folderId: id, name: value }));
	};

	return (
		<Input
			ref={ref}
			size="xs"
			containerClassName="min-w-0 flex-1"
			aria-label="Name of the folder"
			value={value}
			onChange={(event) => setValue(event.target.value)}
			onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
			onBlur={finish}
		/>
	);
}
