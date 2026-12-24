"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Progress } from "@/components/ui/progress";
import { useEditor } from "@/editor/use-editor";
import { listOffline, relinkOffline } from "../app/import-project";
import { plural } from "../warnings";
import { FilePicker } from "./file-picker";
import { messageOf } from "./message";

/** Files the open project is still missing, and a way to give them back. */
export function OfflineList() {
	// Only to redraw when clips or media change.
	useEditor((editor) => [editor.media.getAssets(), editor.scenes.getScenes()]);
	const [share, setShare] = useState<number | null>(null);
	const offline = listOffline();
	if (offline.length === 0) return null;

	const link = async (files: File[]) => {
		if (files.length === 0) return;
		setShare(0);
		try {
			const { linked, missing } = await relinkOffline({ files, onProgress: setShare });
			if (linked.length === 0) toast.error("None of those files match the missing ones");
			else if (missing.length === 0) toast.success("Every file is linked");
			else toast.success(`Linked ${plural(linked.length, "file")}, ${missing.length} still missing`);
		} catch (error) {
			console.error("Couldn't link media", error);
			toast.error("Couldn't link the files", { description: messageOf(error) });
		} finally {
			setShare(null);
		}
	};

	return (
		<section aria-label="Missing media" className="flex flex-col gap-2 text-sm">
			<div className="flex items-center justify-between gap-3">
				<h3 className="font-medium">This project is missing {plural(offline.length, "file")}</h3>
				{share === null ? (
					<div className="flex gap-2">
						<FilePicker label="Choose files" onFiles={link} />
						<FilePicker label="Look in a folder" isFolder onFiles={link} />
					</div>
				) : (
					<Progress value={share * 100} aria-label="Linking" className="max-w-40" />
				)}
			</div>
			<ul className="bg-accent text-muted-foreground scrollbar-thin max-h-28 overflow-y-auto rounded-xl px-3 py-2 text-xs">
				{offline.map(({ placeholderId, name, path }) => (
					<li key={placeholderId} className="truncate py-0.5" title={path ?? name}>
						{name}
					</li>
				))}
			</ul>
		</section>
	);
}
