"use client";

import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { getHost } from "@/agent/host";
import { Button } from "@/components/ui/button";
import { DialogBody, DialogFooter } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/utils/ui";
import { exportOpenTimeline, saveTimeline, saveTimelineWithMedia } from "../app/export-project";
import { saveProjectFile } from "../app/project-file";
import type { SavedFile } from "../app/save-file";
import type { ExportedTimeline } from "../export";
import type { ExchangeFormat } from "../types";
import { messageOf } from "./message";
import { Notes } from "./notes";
import { EXPORT_TARGETS, FORMAT_NAMES, type ExportTarget } from "./targets";

type Preview =
	| { state: "working" }
	| { state: "ready"; exported: ExportedTimeline }
	| { state: "impossible"; reason: string };

/** Converts ahead of time, to say what won't come along before anything is saved. */
function usePreview(format: ExchangeFormat | undefined): Preview {
	const [preview, setPreview] = useState<Preview>({ state: "working" });
	useEffect(() => {
		if (!format) return;
		let isCurrent = true;
		setPreview({ state: "working" });
		exportOpenTimeline({ format }).then(
			(exported) => isCurrent && setPreview({ state: "ready", exported }),
			(error) => isCurrent && setPreview({ state: "impossible", reason: messageOf(error) }),
		);
		return () => {
			isCurrent = false;
		};
	}, [format]);
	return preview;
}

function announce(file: SavedFile) {
	const { path } = file;
	const host = getHost();
	toast.success(`Saved ${file.name}`, {
		...(path && host && { action: { label: "Show", onClick: () => host.export.reveal(path) } }),
	});
}

function TargetList({
	selected,
	onSelect,
}: {
	selected: ExportTarget;
	onSelect: (target: ExportTarget) => void;
}) {
	const name = useId();
	return (
		<fieldset className="flex flex-col gap-0.5">
			<legend className="sr-only">Where to</legend>
			{EXPORT_TARGETS.map((target) => (
				<label
					key={target.id}
					className={cn(
						"has-focus-visible:ring-ring cursor-pointer rounded-lg px-3 py-2 text-sm has-focus-visible:ring-2",
						target.id === selected.id ? "bg-primary text-primary-foreground" : "hover:bg-accent",
					)}
				>
					<input
						type="radio"
						name={name}
						value={target.id}
						checked={target.id === selected.id}
						onChange={() => onSelect(target)}
						className="sr-only"
					/>
					{target.name}
				</label>
			))}
		</fieldset>
	);
}

export function ExportPanel({ onDone }: { onDone: () => void }) {
	const [target, setTarget] = useState(EXPORT_TARGETS[0]);
	const [format, setFormat] = useState<ExchangeFormat | undefined>(target.formats[0]);
	const [withMedia, setWithMedia] = useState(false);
	const [progress, setProgress] = useState<number | null>(null);
	const stop = useRef<AbortController | null>(null);
	const switchId = useId();
	const preview = usePreview(format);
	const isProject = target.id === "project";
	const isSaving = progress !== null;
	const canSave = !isSaving && (isProject || preview.state === "ready");

	useEffect(() => () => stop.current?.abort(), []);

	const select = (next: ExportTarget) => {
		if (isSaving) return;
		setTarget(next);
		setFormat(next.formats[0]);
	};

	const save = async () => {
		const controller = new AbortController();
		stop.current = controller;
		const options = { onProgress: setProgress, signal: controller.signal };
		setProgress(0);
		try {
			let file: SavedFile | null = null;
			if (isProject) file = await saveProjectFile(options);
			else if (format) {
				const save = target.usesMedia && withMedia ? saveTimelineWithMedia : saveTimeline;
				file = (await save({ format, ...options })).file;
			}
			if (!file) return;
			announce(file);
			onDone();
		} catch (error) {
			if (controller.signal.aborted) return;
			console.error("Couldn't export the timeline", error);
			toast.error("Couldn't save the file", { description: messageOf(error) });
		} finally {
			setProgress(null);
		}
	};

	const copy = async () => {
		if (preview.state !== "ready") return;
		await navigator.clipboard.writeText(preview.exported.text);
		toast.success("Copied. Paste it into the video's description.");
	};

	return (
		<>
			<DialogBody className="scrollbar-thin grid min-h-80 grow grid-cols-[12rem_1fr] gap-6 overflow-y-auto">
				<TargetList selected={target} onSelect={select} />
				<div className="flex min-w-0 flex-col gap-4">
					<p className="text-sm">{target.description}</p>
					{target.formats.length > 1 && format && (
						<div className="flex items-center justify-between gap-4 text-sm">
							<span>File type</span>
							<Select
								value={format}
								onValueChange={(value) => setFormat(value as ExchangeFormat)}
								disabled={isSaving}
							>
								<SelectTrigger aria-label="File type">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{target.formats.map((option) => (
										<SelectItem key={option} value={option}>
											{FORMAT_NAMES[option]}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					)}
					{target.usesMedia && (
						<div className="flex items-center justify-between gap-4 text-sm">
							<label htmlFor={switchId}>
								Pack the media files too
								<span className="text-muted-foreground block text-xs">
									{withMedia
										? "Saves a zip. Unpack it before opening the timeline."
										: "Off: the other editor asks where your original files are."}
								</span>
							</label>
							<Switch id={switchId} checked={withMedia} onCheckedChange={setWithMedia} disabled={isSaving} />
						</div>
					)}
					{!isProject && preview.state === "working" && <Spinner className="text-muted-foreground" />}
					{!isProject && preview.state === "impossible" && (
						<p className="text-muted-foreground text-sm" role="status">
							{preview.reason}
						</p>
					)}
					{!isProject && preview.state === "ready" && (
						<>
							{(target.id === "chapters" || target.id === "subtitles") && (
								<pre className="bg-accent scrollbar-thin max-h-44 overflow-auto rounded-xl p-3 text-xs">
									{preview.exported.text.slice(0, 4000)}
								</pre>
							)}
							<Notes title="Good to know" notes={preview.exported.warnings} />
						</>
					)}
					{target.howTo && <p className="text-muted-foreground text-xs">{target.howTo}</p>}
				</div>
			</DialogBody>
			<DialogFooter className="items-center">
				{isSaving && <Progress value={progress * 100} aria-label="Saving" className="mr-auto max-w-56" />}
				{target.id === "chapters" && (
					<Button variant="outline" onClick={copy} disabled={preview.state !== "ready"}>
						Copy
					</Button>
				)}
				{isSaving ? (
					<Button variant="outline" onClick={() => stop.current?.abort()}>
						Stop
					</Button>
				) : (
					<Button onClick={save} disabled={!canSave}>
						Save
					</Button>
				)}
			</DialogFooter>
		</>
	);
}
