"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useEditor } from "@/editor/use-editor";
import { keepVersion, restoreVersion } from "../actions";
import { describeLength, describeReason, groupByDay } from "../describe";
import { listVersions } from "../storage";
import type { VersionInfo } from "../types";

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : undefined);

/** Earlier versions of the open project, to go back to. */
export function VersionsDialog({ isOpen, onOpenChange }: { isOpen: boolean; onOpenChange: (isOpen: boolean) => void }) {
	return (
		<Dialog open={isOpen} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-md">
				<DialogHeader>
					<DialogTitle>Earlier versions</DialogTitle>
				</DialogHeader>
				<DialogBody className="gap-4">{isOpen && <Versions close={() => onOpenChange(false)} />}</DialogBody>
			</DialogContent>
		</Dialog>
	);
}

function Versions({ close }: { close: () => void }) {
	const editor = useEditor();
	const projectId = useEditor((e) => e.project.getActive().metadata.id);
	const [versions, setVersions] = useState<VersionInfo[] | null>(null);
	const [busyId, setBusyId] = useState<string | null>(null);
	const [name, setName] = useState("");

	const refresh = useCallback(
		() =>
			listVersions({ projectId })
				.then(setVersions)
				.catch((error) => {
					setVersions([]);
					toast.error("The versions couldn't be read", { description: reasonOf(error) });
				}),
		[projectId],
	);
	useEffect(() => {
		void refresh();
	}, [refresh]);

	const keep = async () => {
		if (!name.trim() || busyId) return;
		setBusyId("new");
		try {
			await keepVersion({ editor, name });
			setName("");
			await refresh();
		} catch (error) {
			toast.error("The version wasn't kept", { description: reasonOf(error) });
		} finally {
			setBusyId(null);
		}
	};

	const goBack = async (version: VersionInfo) => {
		setBusyId(version.id);
		try {
			const { missingMedia } = await restoreVersion({ editor, id: version.id });
			close();
			toast.success("You're back at the earlier version", {
				description:
					missingMedia > 0
						? `${missingMedia} ${missingMedia === 1 ? "file it uses was" : "files it uses were"} removed from the project since.`
						: undefined,
				action: { label: "Undo", onClick: () => editor.command.undo() },
			});
		} catch (error) {
			toast.error("Couldn't go back to that version", { description: reasonOf(error) });
			setBusyId(null);
		}
	};

	return (
		<>
			<form
				className="flex items-center gap-2"
				onSubmit={(event) => {
					event.preventDefault();
					void keep();
				}}
			>
				<Input aria-label="Name for this version" placeholder="Name it as it is now" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
				<Button type="submit" variant="secondary" disabled={!name.trim() || busyId !== null}>
					Keep
				</Button>
			</form>
			{versions === null ? (
				<Spinner className="self-center" />
			) : versions.length === 0 ? (
				<p className="text-muted-foreground text-sm">Nothing yet. A version is kept every few minutes while you edit.</p>
			) : (
				<div className="scrollbar-hidden flex max-h-[50vh] flex-col gap-4 overflow-y-auto" data-testid="versions">
					{groupByDay({ versions, now: Date.now() }).map(({ day, versions: ofDay }) => (
						<section key={day} className="flex flex-col gap-1.5">
							<h3 className="text-muted-foreground px-1 text-xs font-medium">{day}</h3>
							<ul className="group-card divide-border flex flex-col divide-y">
								{ofDay.map((version) => (
									<li key={version.id} className="flex items-center gap-3 px-3 py-2">
										<div className="min-w-0 flex-1">
											<p className="truncate text-sm">{describeReason(version)}</p>
											<p className="text-muted-foreground text-xs tabular-nums">
												{new Date(version.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}, {version.clips} {version.clips === 1 ? "clip" : "clips"}, {describeLength(version.duration)} long
											</p>
										</div>
										<Button variant="outline" size="sm" disabled={busyId !== null} onClick={() => void goBack(version)}>
											{busyId === version.id ? <Spinner /> : "Go back"}
										</Button>
									</li>
								))}
							</ul>
						</section>
					))}
				</div>
			)}
		</>
	);
}
