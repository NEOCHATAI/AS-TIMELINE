"use client";

import { Button } from "../ui/button";
import { useRef, useState, useSyncExternalStore } from "react";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { RenameProjectDialog } from "@/project/components/rename-project-dialog";
import { DeleteProjectDialog } from "@/project/components/delete-project-dialog";
import { useRouter } from "next/navigation";
import { ExportButton } from "./export-button";
import { ThemeToggle } from "../theme-toggle";
import { PROJECTS_HREF } from "@/editor/routes";
import { AgentPill } from "@/agent/agent-pill";
import { useExchangeStore } from "@/interchange/exchange-store";
import { saveProjectFile } from "@/interchange/app/project-file";
import { getHost } from "@/agent/host";
import { toast } from "sonner";
import { useEditor } from "@/editor/use-editor";
import { VersionsDialog } from "@/versions/components/versions-dialog";
import { Clock01Icon, CommandIcon, FileDownloadIcon, FileImportIcon, Logout05Icon, PackageOpenIcon, Share03Icon } from "@hugeicons/core-free-icons";
import { invokeAction } from "@/actions";
import { useActionHandler } from "@/actions/use-action-handler";
import { useShortcutLabel } from "@/actions/use-shortcut-label";
import { HugeiconsIcon } from "@hugeicons/react";
import { ShortcutsDialog } from "@/actions/components/shortcuts-dialog";
import Image from "next/image";
import { cn } from "@/utils/ui";
import { WorkspaceSwitcher } from "./workspace-switcher";

export function EditorHeader() {
	return (
		<header className="titlebar grid h-[3.1rem] shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3">
			<div className="flex min-w-0 items-center gap-1.5">
				<ProjectDropdown />
				<EditableProjectName />
				<SaveStatus />
			</div>
			<WorkspaceSwitcher />
			<nav className="flex items-center justify-end gap-1.5">
				<AgentPill />
				<ShortcutsButton />
				<ThemeToggle />
				<ExportButton />
			</nav>
		</header>
	);
}

const SAVE_LABELS = { saved: "Saved", saving: "Saving…", failed: "Not saved" };

function SaveStatus() {
	const editor = useEditor();
	const state = useSyncExternalStore(
		(onChange) => editor.save.subscribe(onChange),
		() => editor.save.getState(),
		() => "saved" as const,
	);
	return (
		<span
			data-testid="save-state"
			className={cn("hidden shrink-0 text-xs lg:inline", state === "failed" ? "text-destructive" : "text-muted-foreground")}
			aria-live="polite"
		>
			{SAVE_LABELS[state]}
		</span>
	);
}

function ShortcutsButton() {
	const [isOpen, setIsOpen] = useState(false);
	const key = useShortcutLabel("show-shortcuts");
	useActionHandler("show-shortcuts", () => setIsOpen(true), undefined);

	return (
		<>
			<Button
				variant="ghost"
				size="icon"
				className="size-8"
				onClick={() => setIsOpen(true)}
				title={key ? `Keyboard shortcuts (${key})` : "Keyboard shortcuts"}
				aria-label="Keyboard shortcuts"
			>
				<KeyboardGlyph />
			</Button>
			<ShortcutsDialog isOpen={isOpen} onOpenChange={setIsOpen} />
		</>
	);
}

/** The icon set's own keyboard reads as a robot at this size. */
function KeyboardGlyph() {
	return (
		<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" aria-hidden>
			<rect x="2.25" y="5.75" width="19.5" height="12.5" rx="3" />
			<path d="M6 9.75h.01M9 9.75h.01M12 9.75h.01M15 9.75h.01M18 9.75h.01M8.5 14.5h7" strokeWidth={1.8} />
		</svg>
	);
}

function ProjectDropdown() {
	const [openDialog, setOpenDialog] = useState<"delete" | "rename" | "versions" | null>(null);
	const [isExiting, setIsExiting] = useState(false);
	const router = useRouter();
	const editor = useEditor();
	const activeProject = useEditor((e) => e.project.getActive());
	const showExchange = useExchangeStore((state) => state.show);

	const leave = () => {
		editor.project.closeProject();
		router.push(PROJECTS_HREF);
	};

	const handleExit = async () => {
		if (isExiting) return;
		setIsExiting(true);

		try {
			await editor.project.prepareExit();
		} catch (error) {
			console.error("Failed to prepare project exit:", error);
		}
		if (!editor.save.getHasFailed()) return leave();
		setIsExiting(false);
		toast.error("The project isn't saved, so it stays open", { action: { label: "Leave without saving", onClick: leave } });
	};

	const handleSaveFile = async () => {
		const canceller = new AbortController();
		const id = "save-project-file";
		const show = (share: number) =>
			toast.loading(`Saving the project and its media, ${Math.floor(share * 100)}%`, {
				id,
				action: { label: "Cancel", onClick: () => canceller.abort() },
			});
		try {
			const saved = await saveProjectFile({ onProgress: show, signal: canceller.signal });
			toast.dismiss(id);
			if (!saved) return;
			const { name, path } = saved;
			toast.success(`Saved ${name}`, {
				action: path ? { label: "Show file", onClick: () => getHost()?.export.reveal(path) } : undefined,
			});
		} catch (error) {
			toast.dismiss(id);
			if (canceller.signal.aborted) return;
			toast.error("The project file wasn't saved", {
				description: error instanceof Error ? error.message : undefined,
			});
		}
	};

	const handleSaveProjectName = async (newName: string) => {
		if (
			activeProject &&
			newName.trim() &&
			newName !== activeProject.metadata.name
		) {
			try {
				await editor.project.renameProject({
					id: activeProject.metadata.id,
					name: newName.trim(),
				});
			} catch (error) {
				toast.error("Failed to rename project", {
					description:
						error instanceof Error ? error.message : "Please try again",
				});
			} finally {
				setOpenDialog(null);
			}
		}
	};

	const handleDeleteProject = async () => {
		if (activeProject) {
			try {
				await editor.project.deleteProjects({
					ids: [activeProject.metadata.id],
				});
				router.push(PROJECTS_HREF);
			} catch (error) {
				toast.error("Failed to delete project", {
					description:
						error instanceof Error ? error.message : "Please try again",
				});
			} finally {
				setOpenDialog(null);
			}
		}
	};

	return (
		<>
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button variant="ghost" size="icon" className="size-9 p-0.5" aria-label="Project menu">
						<Image
							src="/brand/icon-64.png"
							alt=""
							width={64}
							height={64}
							className="size-7"
						/>
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="start" className="z-100 w-60">
					<DropdownMenuItem
						onClick={handleSaveFile}
						icon={<HugeiconsIcon icon={FileDownloadIcon} />}
					>
						Save project file…
					</DropdownMenuItem>
					<DropdownMenuItem
						onClick={() => setOpenDialog("versions")}
						icon={<HugeiconsIcon icon={Clock01Icon} />}
					>
						Earlier versions…
					</DropdownMenuItem>
					<DropdownMenuItem
						onClick={() => showExchange({ mode: "export" })}
						icon={<HugeiconsIcon icon={Share03Icon} />}
					>
						Send to another editor…
					</DropdownMenuItem>
					<DropdownMenuItem
						onClick={() => showExchange({ mode: "import" })}
						icon={<HugeiconsIcon icon={FileImportIcon} />}
					>
						Bring in a timeline…
					</DropdownMenuItem>
					<DropdownMenuItem
						onClick={() => invokeAction("import-media")}
						icon={<HugeiconsIcon icon={PackageOpenIcon} />}
					>
						Add media, effects or fonts…
					</DropdownMenuItem>
					<DropdownMenuSeparator />
					<DropdownMenuItem
						onClick={handleExit}
						disabled={isExiting}
						icon={<HugeiconsIcon icon={Logout05Icon} />}
					>
						Exit project
					</DropdownMenuItem>

					<DropdownMenuItem
						onClick={() => invokeAction("show-shortcuts")}
						icon={<HugeiconsIcon icon={CommandIcon} />}
					>
						Shortcuts
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
			<RenameProjectDialog
				isOpen={openDialog === "rename"}
				onOpenChange={(isOpen) => setOpenDialog(isOpen ? "rename" : null)}
				onConfirm={(newName) => handleSaveProjectName(newName)}
				projectName={activeProject?.metadata.name || ""}
			/>
			<VersionsDialog
				isOpen={openDialog === "versions"}
				onOpenChange={(isOpen) => setOpenDialog(isOpen ? "versions" : null)}
			/>
			<DeleteProjectDialog
				isOpen={openDialog === "delete"}
				onOpenChange={(isOpen) => setOpenDialog(isOpen ? "delete" : null)}
				onConfirm={handleDeleteProject}
				projectNames={[activeProject?.metadata.name || ""]}
			/>
		</>
	);
}

function EditableProjectName() {
	const editor = useEditor();
	const activeProject = useEditor((e) => e.project.getActive());
	const [isEditing, setIsEditing] = useState(false);
	const inputRef = useRef<HTMLInputElement>(null);
	const originalNameRef = useRef("");

	const projectName = activeProject?.metadata.name || "";

	const startEditing = () => {
		if (isEditing) return;
		originalNameRef.current = projectName;
		setIsEditing(true);

		requestAnimationFrame(() => {
			inputRef.current?.select();
		});
	};

	const saveEdit = async () => {
		if (!inputRef.current || !activeProject) return;
		const newName = inputRef.current.value.trim();
		setIsEditing(false);

		if (!newName) {
			inputRef.current.value = originalNameRef.current;
			return;
		}

		if (newName !== originalNameRef.current) {
			try {
				await editor.project.renameProject({
					id: activeProject.metadata.id,
					name: newName,
				});
			} catch (error) {
				toast.error("Failed to rename project", {
					description:
						error instanceof Error ? error.message : "Please try again",
				});
			}
		}
	};

	const handleKeyDown = (event: React.KeyboardEvent) => {
		if (event.key === "Enter") {
			event.preventDefault();
			inputRef.current?.blur();
		} else if (event.key === "Escape") {
			event.preventDefault();
			if (inputRef.current) {
				inputRef.current.value = originalNameRef.current;
				inputRef.current.setSelectionRange(0, 0);
			}
			setIsEditing(false);
			inputRef.current?.blur();
		}
	};

	return (
		<input
			ref={inputRef}
			type="text"
			defaultValue={projectName}
			readOnly={!isEditing}
			onClick={startEditing}
			onBlur={saveEdit}
			onKeyDown={handleKeyDown}
			style={{ fieldSizing: "content" }}
			className={cn(
				"h-8 min-w-12 max-w-64 cursor-pointer truncate rounded-full bg-transparent px-3 text-[0.86rem] font-semibold outline-none hover:bg-accent",
				isEditing && "ring-2 ring-ring cursor-text hover:bg-transparent",
			)}
		/>
	);
}
