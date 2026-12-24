"use client";

import { useCallback, useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { CheckmarkCircle02Icon, FileImportIcon, HelpCircleIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { DialogBody, DialogFooter } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Segmented } from "@/components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { useEditor } from "@/editor/use-editor";
import { cn } from "@/utils/ui";
import {
	applyImport,
	findMedia,
	importAsNewProject,
	isTimelineEmpty,
	type FoundMedia,
	type ImportPlace,
	type ImportSummary,
} from "../app/import-project";
import { importProjectFile } from "../app/project-file";
import { importTimeline, type ImportedTimeline } from "../import";
import { PACKAGE_EXTENSION } from "../package/project-package";
import { fileExtension } from "../paths";
import { looksLikeMedia } from "../relink";
import { formatTimecode, rateToFloat, ticksToFrames } from "../time";
import { timelineDuration } from "../types";
import { plural } from "../warnings";
import { FilePicker } from "./file-picker";
import { messageOf } from "./message";
import { Notes } from "./notes";
import { OfflineList } from "./offline-list";

const ACCEPT = ".otio,.otioz,.xml,.fcpxml,.edl,.srt,.vtt,.astimeline";

function DropArea({ children, onFiles }: { children: ReactNode; onFiles: (files: File[]) => void }) {
	const [isOver, setIsOver] = useState(false);
	const handle = (over: boolean) => (event: DragEvent) => {
		if (!event.dataTransfer.types.includes("Files")) return;
		event.preventDefault();
		event.stopPropagation();
		setIsOver(over);
	};
	return (
		<section
			aria-label="Drop files here"
			className={cn("flex flex-col gap-4 rounded-xl", isOver && "ring-primary ring-2")}
			onDragEnter={handle(true)}
			onDragOver={handle(true)}
			onDragLeave={handle(false)}
			onDrop={(event) => {
				handle(false)(event);
				onFiles([...event.dataTransfer.files]);
			}}
		>
			{children}
		</section>
	);
}

function Facts({ imported }: { imported: ImportedTimeline }) {
	const { timeline } = imported;
	const { rate, size, tracks, markers } = timeline;
	const clips = tracks.reduce((sum, track) => sum + track.clips.length, 0);
	const facts = [
		formatTimecode({ frames: ticksToFrames(timelineDuration(timeline), rate), rate, dropFrame: timeline.dropFrame }),
		`${Number(rateToFloat(rate).toFixed(3))} fps`,
		...(size ? [`${size.width} × ${size.height}`] : []),
		`${plural(clips, "clip")} on ${plural(tracks.length, "track")}`,
		...(markers.length > 0 ? [plural(markers.length, "marker")] : []),
	];
	return (
		<div>
			<h3 className="truncate font-medium">{timeline.name || imported.fileName}</h3>
			<p className="text-muted-foreground text-sm tabular-nums">{facts.join(" · ")}</p>
		</div>
	);
}

function MediaList({ found, onFiles }: { found: FoundMedia[]; onFiles: (files: File[]) => void }) {
	const missing = found.filter(({ match }) => !match).length;
	return (
		<section aria-label="Media" className="flex flex-col gap-2">
			<div className="flex items-center justify-between gap-3 text-sm">
				<h3 className="font-medium">
					{missing === 0 ? `All ${plural(found.length, "file")} found` : `${plural(missing, "file")} to find`}
				</h3>
				{missing > 0 && (
					<div className="flex gap-2">
						<FilePicker label="Choose files" onFiles={onFiles} />
						<FilePicker label="Look in a folder" isFolder onFiles={onFiles} />
					</div>
				)}
			</div>
			<ul className="bg-accent scrollbar-thin max-h-48 overflow-y-auto rounded-xl py-1 text-sm">
				{found.toSorted((a, b) => Number(a.match !== null) - Number(b.match !== null)).map(({ media, match }) => (
					<li key={media.id} className="flex items-center gap-2 px-3 py-1.5" title={media.path ?? media.name}>
						<HugeiconsIcon
							icon={match ? CheckmarkCircle02Icon : HelpCircleIcon}
							className={cn("size-4 shrink-0", match ? "text-constructive" : "text-caution")}
							aria-hidden="true"
						/>
						<span className="min-w-0 grow truncate">{media.name}</span>
						<span className="text-muted-foreground max-w-48 shrink-0 truncate text-xs">
							{match ? (match.name === media.name ? "Found" : match.name) : "Not found"}
						</span>
					</li>
				))}
			</ul>
			{missing > 0 && (
				<p className="text-muted-foreground text-xs">
					You can import now and link the rest later. Missing clips keep their place on the timeline.
				</p>
			)}
		</section>
	);
}

type Step =
	| { name: "pick" }
	| { name: "reading" }
	| { name: "review"; imported: ImportedTimeline; source: File[] }
	| { name: "importing"; share: number }
	| { name: "done"; summary: ImportSummary }
	| { name: "project"; projectId: string; title: string; warnings: string[] };

const PLACES = [
	{ value: "this timeline", label: "Replace this timeline" },
	{ value: "new scene", label: "Add as a new scene" },
] as const;

export function ImportPanel({
	initialFiles,
	onDone,
	onOpenProject,
}: {
	initialFiles?: File[];
	onDone: () => void;
	onOpenProject: (projectId: string) => void;
}) {
	const [step, setStep] = useState<Step>({ name: "pick" });
	const [problem, setProblem] = useState<string | null>(null);
	const [media, setMedia] = useState<File[]>([]);
	const [place, setPlace] = useState<ImportPlace>("this timeline");
	const hasProject = useEditor((editor) => editor.project.getActiveOrNull() !== null);
	const isEmpty = useEditor((editor) => {
		const scene = editor.scenes.getActiveSceneOrNull();
		return !scene || isTimelineEmpty(scene.tracks);
	});

	const read = useCallback(
		async ({ files, sequenceIndex }: { files: File[]; sequenceIndex?: number }) => {
			if (files.length === 0) return;
			setProblem(null);
			setStep({ name: "reading" });
			try {
				const project = files.find(({ name }) => fileExtension(name) === PACKAGE_EXTENSION);
				if (project) {
					const { projectId, name, warnings } = await importProjectFile({
						file: project,
						onProgress: (share) => setStep({ name: "importing", share }),
					});
					setStep({ name: "project", projectId, title: name, warnings });
					return;
				}
				const imported = await importTimeline({ files, options: { sequenceIndex } });
				setStep({ name: "review", imported, source: files });
			} catch (error) {
				setProblem(messageOf(error));
				setStep({ name: "pick" });
			}
		},
		[],
	);

	const hasStarted = useRef(false);
	useEffect(() => {
		if (hasStarted.current || !initialFiles?.length) return;
		hasStarted.current = true;
		void read({ files: initialFiles });
	}, [initialFiles, read]);

	const addFiles = (files: File[]) => {
		const found = files.filter(looksLikeMedia);
		const others = files.filter((file) => !looksLikeMedia(file));
		if (found.length > 0) setMedia((current) => [...current, ...found]);
		else if (others.length > 0) void read({ files });
	};

	const run = async (imported: ImportedTimeline, source: File[]) => {
		setStep({ name: "importing", share: 0 });
		try {
			const onProgress = (share: number) => setStep({ name: "importing", share });
			if (!hasProject) {
				const { projectId, name, warnings, offline } = await importAsNewProject({ imported, files: media, onProgress });
				setStep({
					name: "project",
					projectId,
					title: name,
					warnings:
						offline.length > 0
							? [`${plural(offline.length, "file")} still missing. Link ${offline.length === 1 ? "it" : "them"} from this window once the project is open.`, ...warnings]
							: warnings,
				});
				return;
			}
			const summary = await applyImport({
				imported,
				files: media,
				place: isEmpty ? "this timeline" : place,
				onProgress,
			});
			if (summary.warnings.length === 0 && summary.offline.length === 0) {
				toast.success(`Imported ${plural(summary.clips, "clip")}`);
				onDone();
			} else setStep({ name: "done", summary });
		} catch (error) {
			console.error("Couldn't import the timeline", error);
			setProblem(messageOf(error));
			setStep({ name: "review", imported, source });
		}
	};

	if (step.name === "reading" || step.name === "importing") {
		return (
			<DialogBody className="min-h-80 grow items-center justify-center">
				<Spinner className="text-muted-foreground size-6" />
				<p className="text-muted-foreground text-sm" role="status">
					{step.name === "reading" ? "Reading the timeline" : "Copying media into the project"}
				</p>
				{step.name === "importing" && (
					<Progress value={step.share * 100} aria-label="Importing" className="max-w-56" />
				)}
			</DialogBody>
		);
	}

	if (step.name === "done") {
		const { clips, offline, warnings } = step.summary;
		return (
			<>
				<DialogBody className="scrollbar-thin min-h-80 grow overflow-y-auto">
					<h3 className="font-medium">Imported {plural(clips, "clip")}</h3>
					{offline.length > 0 && (
						<p className="text-sm">
							{plural(offline.length, "file")} still missing: {offline.slice(0, 6).map(({ name }) => name).join(", ")}
							{offline.length > 6 && ` and ${offline.length - 6} more`}. Open this window again to link{" "}
							{offline.length === 1 ? "it" : "them"}.
						</p>
					)}
					<Notes title="Worth checking" notes={warnings} />
				</DialogBody>
				<DialogFooter>
					<Button onClick={onDone}>Done</Button>
				</DialogFooter>
			</>
		);
	}

	if (step.name === "project") {
		return (
			<>
				<DialogBody className="scrollbar-thin min-h-80 grow overflow-y-auto">
					<h3 className="font-medium">“{step.title}” is in your projects</h3>
					<Notes title="Worth checking" notes={step.warnings} />
				</DialogBody>
				<DialogFooter>
					<Button variant="outline" onClick={onDone}>
						Later
					</Button>
					<Button onClick={() => onOpenProject(step.projectId)}>Open it</Button>
				</DialogFooter>
			</>
		);
	}

	if (step.name === "review") {
		const { imported, source } = step;
		const { sequences, sequenceIndex, timeline, warnings, format } = imported;
		const isSubtitles = format === "srt" || format === "vtt";
		const found = isSubtitles
			? []
			: findMedia({ media: timeline.media, files: [...imported.mediaFiles, ...media] });
		return (
			<>
				<DialogBody className="scrollbar-thin min-h-80 grow overflow-y-auto">
					<DropArea onFiles={addFiles}>
						<Facts imported={imported} />
						{sequences.length > 1 && (
							<div className="flex items-center justify-between gap-4 text-sm">
								<span>Timeline in this file</span>
								<Select
									value={String(sequenceIndex)}
									onValueChange={(value) => read({ files: source, sequenceIndex: Number(value) })}
								>
									<SelectTrigger aria-label="Timeline in this file" className="max-w-64">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{sequences.map((name, index) => (
											// biome-ignore lint/suspicious/noArrayIndexKey: names repeat, the order is fixed
											<SelectItem key={index} value={String(index)}>
												{name || `Timeline ${index + 1}`}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						)}
						{found.length > 0 && <MediaList found={found} onFiles={addFiles} />}
						{!isSubtitles && !isEmpty && (
							<Segmented label="Where to put it" items={PLACES} value={place} onChange={setPlace} />
						)}
						<Notes title="What didn't come along" notes={warnings} />
						{problem && (
							<p className="text-destructive text-sm" role="alert">
								{problem}
							</p>
						)}
					</DropArea>
				</DialogBody>
				<DialogFooter>
					<Button variant="outline" onClick={() => setStep({ name: "pick" })}>
						Back
					</Button>
					<Button onClick={() => run(imported, source)}>
						{isSubtitles && hasProject ? "Add captions" : "Import"}
					</Button>
				</DialogFooter>
			</>
		);
	}

	return <PickStep problem={problem} hasProject={hasProject} onFiles={(files) => read({ files })} />;
}

function PickStep({
	problem,
	hasProject,
	onFiles,
}: {
	problem: string | null;
	hasProject: boolean;
	onFiles: (files: File[]) => void;
}) {
	return (
		<DialogBody className="scrollbar-thin min-h-80 grow overflow-y-auto">
			<DropArea onFiles={onFiles}>
				<div className="border-border flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-12 text-center">
					<HugeiconsIcon icon={FileImportIcon} className="text-muted-foreground size-8" aria-hidden="true" />
					<p className="text-sm font-medium">Drop a timeline or project here</p>
					<p className="text-muted-foreground max-w-sm text-xs">
						From DaVinci Resolve, Premiere Pro, Final Cut Pro, Avid and others: OTIO, XML, FCPXML or EDL. Subtitles (SRT,
						VTT) and AS: TIMELINE projects work too.
					</p>
					<FilePicker label="Choose a file" variant="default" accept={ACCEPT} onFiles={onFiles} />
				</div>
				{problem && (
					<p className="text-destructive text-sm" role="alert">
						{problem}
					</p>
				)}
			</DropArea>
			{hasProject && <OfflineList />}
		</DialogBody>
	);
}
