"use client";

import { FolderOpenIcon, TransitionTopIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { canEncodeVideo } from "mediabunny";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useActionHandler } from "@/actions/use-action-handler";
import { useShortcutLabel } from "@/actions/use-shortcut-label";
import { getHost } from "@/agent/host";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import type { EditorCore } from "@/core";
import { useEditor } from "@/editor/use-editor";
import {
	downloadBuffer,
	type ExportCodec,
	type ExportFormat,
	type ExportQuality,
	getExportFileExtension,
	getExportMimeType,
	isAudioOnly,
} from "@/export";
import { createFileDestination } from "@/export/destination";
import {
	CODEC_NAMES,
	codecFor,
	EXPORT_PRESETS,
	type ExportSettings,
	estimateBytes,
	exportSize,
	FORMAT_CODECS,
	formatBytes,
	formatRemaining,
	videoBitrate,
} from "@/export/settings";
import { useExportSettings } from "@/export/settings-store";
import { Picker, Problem, Row } from "@/export/components/fields";
import { frameRateToFloat } from "@/fps/utils";
import { markedRange, type TimeRange } from "@/range/marks";
import { getMarks } from "@/range/read";
import { frameTap } from "@/services/renderer/frame-tap";
import { exportGif, saveFrame, type StillFormat } from "@/stills/actions";
import { GifSetup } from "@/stills/components/gif-setup";
import { PictureSetup } from "@/stills/components/picture-setup";
import { useGifExport } from "@/stills/gif/store";
import { cn } from "@/utils/ui";
import { type MediaTime, mediaTimeToSeconds } from "@/wasm";

type Saved = { path: string; bytes: number };

export function ExportButton() {
	const [isOpen, setIsOpen] = useState(false);
	const [saved, setSaved] = useState<Saved | null>(null);
	const hasProject = useEditor((e) => Boolean(e.project.getActiveOrNull()));
	const video = useEditor((e) => e.project.getExportState());
	const gifProgress = useGifExport((state) => state.progress);
	const isExporting = video.isExporting || gifProgress !== null;
	const progress = video.isExporting ? video.progress : (gifProgress ?? 0);
	const shortcut = useShortcutLabel("export-video");

	useActionHandler("export-video", () => hasProject && setIsOpen(true), undefined);

	useEffect(() => {
		getHost()?.export.progress(isExporting ? progress : null);
	}, [isExporting, progress]);

	return (
		<Popover
			open={isOpen}
			onOpenChange={(open) => {
				setIsOpen(open);
				if (!open) setSaved(null);
			}}
		>
			<PopoverTrigger asChild>
				<button
					type="button"
					className="primary-fill press relative inline-flex h-8 min-w-24 cursor-pointer items-center justify-center gap-1.5 overflow-hidden rounded-full px-4 text-[0.82rem] font-semibold disabled:cursor-not-allowed disabled:opacity-50"
					title={shortcut ? `Export (${shortcut})` : "Export"}
					disabled={!hasProject}
				>
					{isExporting && (
						<span
							aria-hidden
							className="absolute inset-y-0 left-0 bg-white/25 transition-[width] duration-300"
							style={{ width: `${progress * 100}%` }}
						/>
					)}
					{isExporting ? (
						<span className="tabular relative">{Math.floor(progress * 100)}%</span>
					) : (
						<>
							<HugeiconsIcon icon={TransitionTopIcon} className="size-3.5" />
							Export
						</>
					)}
				</button>
			</PopoverTrigger>
			{hasProject && (
				<PopoverContent align="end" className="flex w-[23rem] flex-col gap-4" data-testid="export-panel">
					<ExportPanel saved={saved} onSaved={setSaved} />
				</PopoverContent>
			)}
		</Popover>
	);
}

/** Shared by the panel's lifetime and an export that outlives it. */
async function runExport({
	editor,
	settings,
	range,
}: {
	editor: EditorCore;
	settings: ExportSettings;
	range?: TimeRange;
}): Promise<Saved | null> {
	const project = editor.project.getActive();
	const { format, shortSide, ...rest } = settings;
	const host = getHost();
	const file = host ? await host.export.begin({ name: project.metadata.name, extension: format }) : null;
	if (host && !file) return null;

	editor.playback.pause();
	try {
		const result = await editor.project.export({
			options: {
				...rest,
				format,
				shortSide: shortSide ?? undefined,
				fps: project.settings.fps,
				range,
				destination: host && file ? createFileDestination({ host, token: file.token }) : undefined,
			},
		});
		if (result.cancelled) {
			editor.project.clearExportState();
			return null;
		}
		if (!result.success) throw new Error(result.error ?? "The export stopped.");
		editor.project.clearExportState();
		if (host && file) return await host.export.finish(file.token);
		if (result.buffer) {
			downloadBuffer({
				buffer: result.buffer,
				filename: `${project.metadata.name}${getExportFileExtension({ format })}`,
				mimeType: getExportMimeType({ format }),
			});
		}
		return null;
	} finally {
		// The preview shares its canvas with the export.
		frameTap.requestFrame();
		if (host && file) await host.export.discard(file.token);
	}
}

function ExportPanel({ saved, onSaved }: { saved: Saved | null; onSaved: (saved: Saved | null) => void }) {
	const editor = useEditor();
	const { isExporting, progress } = useEditor((e) => e.project.getExportState());
	const gifProgress = useGifExport((state) => state.progress);
	const [kind, setKind] = useState<ExportKind>("video");
	const [error, setError] = useState<string | null>(null);

	const showFile = (path: string) => ({ action: { label: "Show file", onClick: () => getHost()?.export.reveal(path) } });

	const start = async (settings: ExportSettings, range?: TimeRange) => {
		setError(null);
		onSaved(null);
		try {
			const file = await runExport({ editor, settings, range });
			if (!file) return;
			onSaved(file);
			toast.success("Export finished", showFile(file.path));
		} catch (problem) {
			editor.project.clearExportState();
			setError(messageOf(problem));
		}
	};

	const startGif = async (options: { width: number; fps: number; range?: TimeRange }) => {
		setError(null);
		const controller = new AbortController();
		useGifExport.setState({ stop: () => controller.abort() });
		try {
			const file = await exportGif({
				editor,
				...options,
				onProgress: (done) => useGifExport.setState({ progress: done }),
				signal: controller.signal,
			});
			if (!file?.path) return;
			onSaved({ path: file.path, bytes: file.bytes });
			toast.success("GIF saved", showFile(file.path));
		} catch (problem) {
			console.error("Couldn't make the GIF:", problem);
			const message = messageOf(problem);
			setError(message);
			// The panel may be closed by now.
			toast.error("The GIF wasn't saved", { description: message });
		} finally {
			useGifExport.setState({ progress: null, stop: () => {} });
		}
	};

	const startPicture = async (format: StillFormat) => {
		setError(null);
		try {
			const file = await saveFrame({ editor, format });
			if (file?.path) toast.success("Picture saved", showFile(file.path));
		} catch (problem) {
			console.error("Couldn't save the picture:", problem);
			setError(messageOf(problem));
		}
	};

	if (isExporting) return <Running progress={progress} onCancel={() => editor.project.cancelExport()} />;
	if (gifProgress !== null) return <Running progress={gifProgress} onCancel={() => useGifExport.getState().stop()} />;
	if (saved) return <Finished file={saved} onAgain={() => onSaved(null)} />;
	return (
		<>
			<div className="flex items-center justify-between gap-3">
				<h2 className="text-sm font-semibold">Export</h2>
				<Segmented
					label="What to export"
					value={kind}
					items={KINDS}
					onChange={(next) => {
						setKind(next);
						setError(null);
					}}
				/>
			</div>
			{kind === "video" && <Setup error={error} onExport={start} />}
			{kind === "gif" && <GifSetup error={error} onExport={startGif} />}
			{kind === "picture" && <PictureSetup error={error} onExport={startPicture} />}
		</>
	);
}

type ExportKind = "video" | "gif" | "picture";

const KINDS: Array<{ value: ExportKind; label: string }> = [
	{ value: "video", label: "Video" },
	{ value: "gif", label: "GIF" },
	{ value: "picture", label: "Picture" },
];

const messageOf = (problem: unknown) => (problem instanceof Error ? problem.message : String(problem));

function Running({ progress, onCancel }: { progress: number; onCancel: () => void }) {
	const startedRef = useRef({ at: performance.now(), progress });
	const elapsed = (performance.now() - startedRef.current.at) / 1000;
	const done = progress - startedRef.current.progress;
	const remaining = done > 0.01 && elapsed > 1.5 ? (elapsed / done) * (1 - progress) : Number.POSITIVE_INFINITY;

	return (
		<div className="flex flex-col gap-4">
			<div className="flex items-baseline justify-between">
				<h2 className="text-sm font-semibold">Exporting</h2>
				<span className="text-muted-foreground tabular text-xs">{formatRemaining(remaining)}</span>
			</div>
			<p className="tabular text-4xl font-semibold tracking-tight">{Math.floor(progress * 100)}%</p>
			<Progress value={progress * 100} />
			<p className="text-muted-foreground text-xs">You can close this panel. The export keeps going.</p>
			<Button variant="secondary" onClick={onCancel}>
				Stop export
			</Button>
		</div>
	);
}

function Finished({ file, onAgain }: { file: Saved; onAgain: () => void }) {
	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-col gap-1">
				<h2 className="text-sm font-semibold">Export finished</h2>
				<p className="text-muted-foreground text-xs break-all">{file.path}</p>
				<p className="text-muted-foreground text-xs">{formatBytes(file.bytes)}</p>
			</div>
			<div className="flex gap-2">
				<Button className="flex-1" onClick={() => getHost()?.export.reveal(file.path)}>
					<HugeiconsIcon icon={FolderOpenIcon} />
					Show file
				</Button>
				<Button variant="secondary" className="flex-1" onClick={onAgain}>
					Export again
				</Button>
			</div>
		</div>
	);
}

const SIZES = [
	{ value: "project", label: "Same as project" },
	{ value: "2160", label: "4K" },
	{ value: "1440", label: "1440p" },
	{ value: "1080", label: "1080p" },
	{ value: "720", label: "720p" },
];
const FORMATS: Array<{ value: ExportFormat; label: string }> = [
	{ value: "mp4", label: "MP4" },
	{ value: "mov", label: "MOV" },
	{ value: "webm", label: "WebM" },
	{ value: "wav", label: "WAV (sound only)" },
	{ value: "m4a", label: "M4A (sound only)" },
];
const QUALITIES: Array<{ value: ExportQuality; label: string }> = [
	{ value: "low", label: "Low" },
	{ value: "medium", label: "Medium" },
	{ value: "high", label: "High" },
	{ value: "very_high", label: "Best" },
];

const sameSettings = (a: ExportSettings, b: ExportSettings) =>
	(Object.keys(a) as Array<keyof ExportSettings>).every((key) => a[key] === b[key]);

function Setup({
	error,
	onExport,
}: {
	error: string | null;
	onExport: (settings: ExportSettings, range?: TimeRange) => void;
}) {
	const { settings, set } = useExportSettings();
	const [part, setPart] = useState<"all" | "marked" | "selected">("all");
	const [showsDetails, setShowsDetails] = useState(false);
	const project = useEditor((e) => e.project.getActive());
	const total = useEditor((e) => e.timeline.getTotalDuration());
	const elements = useEditor((e) =>
		e.timeline.getElementsWithTracks({ elements: e.selection.getSelectedElements() }).map(({ element }) => element),
	);

	const selection = useMemo(() => {
		if (elements.length === 0) return null;
		return {
			start: Math.min(...elements.map((element) => element.startTime)) as MediaTime,
			end: Math.max(...elements.map((element) => element.startTime + element.duration)) as MediaTime,
		};
	}, [elements]);
	const marks = useEditor((e) => getMarks({ editor: e }));
	const marked = markedRange({ marks, duration: total });
	const range = (part === "marked" ? marked : part === "selected" ? selection : null) ?? undefined;

	const canvas = project.settings.canvasSize;
	const fps = frameRateToFloat(project.settings.fps);
	const codec = codecFor(settings);
	const size = exportSize({ canvas, shortSide: settings.shortSide });
	const seconds = mediaTimeToSeconds({ time: (range ? range.end - range.start : total) as MediaTime });
	const preset = EXPORT_PRESETS.find((candidate) => sameSettings(candidate.settings, settings));
	const hasPicture = !isAudioOnly(settings.format);
	const isWrongShape = preset?.aspect && Math.abs(canvas.width / canvas.height - preset.aspect) > 0.05;
	const canEncode = useCanEncode({ codec, size, fps, quality: settings.quality, isNeeded: hasPicture });

	return (
		<>
			<div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Presets">
				{EXPORT_PRESETS.map(({ id, name, detail, settings: values }) => (
					<button
						key={id}
						type="button"
						aria-pressed={preset?.id === id}
						onClick={() => set(values)}
						className={cn(
							"press bg-accent flex cursor-pointer flex-col items-start gap-0.5 rounded-xl px-3 py-2.5 text-left",
							preset?.id === id && "ring-primary bg-primary/12 ring-[1.5px]",
						)}
					>
						<span className="text-[0.8rem] font-medium">{name}</span>
						<span className="text-muted-foreground text-[0.7rem]">{detail}</span>
					</button>
				))}
			</div>
			{isWrongShape && (
				<p className="text-muted-foreground text-xs leading-relaxed">
					Your canvas is {canvas.width} × {canvas.height}. {preset.aspect && preset.aspect < 1 ? "Shorts and Reels are upright" : "YouTube is wide"}: change the canvas in Settings if you want it to fill the screen.
				</p>
			)}

			{marked && (
				<div className="group-card text-xs">
					<Row label="Only the marked part">
						<Switch
							aria-label="Only the marked part"
							checked={part === "marked"}
							onCheckedChange={(isOn) => setPart(isOn ? "marked" : "all")}
						/>
					</Row>
				</div>
			)}

			<button
				type="button"
				aria-expanded={showsDetails}
				onClick={() => setShowsDetails((shows) => !shows)}
				className="text-primary w-fit cursor-pointer text-xs font-medium"
			>
				{showsDetails ? "Fewer options" : "More options"}
			</button>
			{showsDetails && (
				<div className="group-card divide-border flex flex-col divide-y text-xs">
					<Row label="Format">
						<Picker
							label="Format"
							value={settings.format}
							options={FORMATS}
							onChange={(format) => set({ ...settings, format, codec: codecFor({ format, codec: settings.codec }) })}
						/>
					</Row>
					{hasPicture && (
						<>
							<Row label="Codec">
								<Picker
									label="Codec"
									value={codec}
									options={FORMAT_CODECS[settings.format].map((value) => ({ value, label: CODEC_NAMES[value] }))}
									onChange={(value) => set({ ...settings, codec: value })}
								/>
							</Row>
							<Row label="Size">
								<Picker
									label="Size"
									value={settings.shortSide === null ? "project" : String(settings.shortSide)}
									options={SIZES}
									onChange={(value) => set({ ...settings, shortSide: value === "project" ? null : Number(value) })}
								/>
							</Row>
						</>
					)}
					{settings.format !== "wav" && (
						<Row label="Quality">
							<Segmented
								label="Quality"
								value={settings.quality}
								items={QUALITIES}
								onChange={(quality) => set({ ...settings, quality })}
							/>
						</Row>
					)}
					{hasPicture && (
						<Row label="Sound">
							<Switch
								aria-label="Include sound"
								checked={settings.includeAudio}
								onCheckedChange={(includeAudio) => set({ ...settings, includeAudio })}
							/>
						</Row>
					)}
					{selection && (
						<Row label="Only the selected clips">
							<Switch
								aria-label="Only the selected clips"
								checked={part === "selected"}
								onCheckedChange={(isOn) => setPart(isOn ? "selected" : "all")}
							/>
						</Row>
					)}
				</div>
			)}

			{error && <Problem>{error}</Problem>}
			{canEncode === false && (
				<Problem>This computer can't make {CODEC_NAMES[codec]} at this size. Choose H.264 or a smaller size.</Problem>
			)}
			<div className="flex items-center justify-between gap-3">
				<p className="text-muted-foreground tabular text-xs leading-relaxed">
					{hasPicture ? `${size.width} × ${size.height}, ${Math.round(fps * 100) / 100} fps` : "48 kHz stereo"}
					<br />
					About {formatBytes(estimateBytes({ settings, size, fps, seconds }))}
				</p>
				<Button disabled={total === 0 || canEncode === false} onClick={() => onExport(settings, range)}>
					{total === 0 ? "Nothing to export" : "Export"}
				</Button>
			</div>
		</>
	);
}

function useCanEncode({
	codec,
	size: { width, height },
	fps,
	quality,
	isNeeded,
}: {
	codec: ExportCodec;
	size: { width: number; height: number };
	fps: number;
	quality: ExportQuality;
	isNeeded: boolean;
}): boolean | null {
	const [answer, setAnswer] = useState<boolean | null>(null);
	useEffect(() => {
		setAnswer(null);
		if (!isNeeded) return;
		let isCurrent = true;
		const bitrate = videoBitrate({ width, height, fps, quality, codec });
		canEncodeVideo(codec, { width, height, bitrate }).then((can) => isCurrent && setAnswer(can));
		return () => {
			isCurrent = false;
		};
	}, [codec, width, height, fps, quality, isNeeded]);
	return answer;
}
