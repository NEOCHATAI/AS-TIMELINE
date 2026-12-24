"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Segmented } from "@/components/ui/segmented";
import { EditorCore } from "@/core";
import { editorHref } from "@/editor/routes";
import { useEditor } from "@/editor/use-editor";
import { installInterchangeHook } from "../app/dev-hook";
import { ExportPanel } from "./export-panel";
import { ImportPanel } from "./import-panel";

if ((process.env.NODE_ENV !== "production" || process.env.AS_TIMELINE_TEST === "1") && typeof window !== "undefined") installInterchangeHook();

export type ExchangeMode = "export" | "import";

const MODES = [
	{ value: "export", label: "Send to" },
	{ value: "import", label: "Bring in" },
] as const;

/** Moves timelines to and from other editors, and whole projects between computers. */
export function ExchangeDialog({
	isOpen,
	onOpenChange,
	initialMode = "export",
	initialFiles,
}: {
	isOpen: boolean;
	onOpenChange: (open: boolean) => void;
	initialMode?: ExchangeMode;
	/** Files dropped or opened elsewhere, read straight away. */
	initialFiles?: File[];
}) {
	const router = useRouter();
	const [mode, setMode] = useState<ExchangeMode>(initialMode);
	const canExport = useEditor((editor) => editor.project.getActiveOrNull() !== null);
	const shown = canExport ? mode : "import";
	const close = () => onOpenChange(false);

	useEffect(() => {
		if (isOpen) setMode(initialMode);
	}, [isOpen, initialMode]);

	const openProject = async (projectId: string) => {
		const editor = EditorCore.getInstance();
		if (editor.project.getActiveOrNull()) await editor.save.flush();
		close();
		router.push(editorHref(projectId));
	};

	return (
		<Dialog open={isOpen} onOpenChange={onOpenChange}>
			<DialogContent className="flex max-h-[85vh] max-w-2xl flex-col p-0">
				<DialogHeader>
					<DialogTitle>Other editors</DialogTitle>
					<DialogDescription>
						{shown === "export"
							? "Carry on with this timeline in another app."
							: "Open a timeline made in another app, or a project file."}
					</DialogDescription>
					{canExport && (
						<Segmented label="Direction" items={MODES} value={shown} onChange={setMode} className="mt-2 self-start" />
					)}
				</DialogHeader>
				{shown === "export" ? (
					<ExportPanel onDone={close} />
				) : (
					<ImportPanel initialFiles={initialFiles} onDone={close} onOpenProject={openProject} />
				)}
			</DialogContent>
		</Dialog>
	);
}
