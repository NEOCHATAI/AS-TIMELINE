"use client";

import { useState, useEffect } from "react";
import { useEditor } from "@/editor/use-editor";
import { formatTimecode } from "opencut-wasm";
import { invokeAction } from "@/actions";
import { useActionHandler } from "@/actions/use-action-handler";
import { useShortcutLabel } from "@/actions/use-shortcut-label";
import { EditableTimecode } from "@/components/editable-timecode";
import { Button } from "@/components/ui/button";
import {
	ChartHistogramIcon,
	FullScreenIcon,
	ArrowLeft01Icon,
	ArrowRight01Icon,
	NextIcon,
	PreviousIcon,
} from "@hugeicons/core-free-icons";
import { useScopesStore } from "@/preview/scopes/scopes-store";
import { HugeiconsIcon } from "@hugeicons/react";
import {
	Select,
	SelectTrigger,
	SelectContent,
	SelectItem,
	SelectSeparator,
} from "@/components/ui/select";
import { PREVIEW_ZOOM_PRESETS } from "@/preview/zoom";
import { usePreviewViewport } from "./preview-viewport";
import { GridPopover } from "./guide-popover";
import { usePreviewStore } from "@/preview/preview-store";
import type { MediaTime } from "@/wasm";
import { LoopButton } from "@/playback/components/loop-button";
import { SpeedBadge } from "@/playback/components/speed-badge";
import { useShuttleKeys } from "@/playback/use-shuttle-keys";
import { MarkButton } from "@/range/components/mark-button";
import { MarkedPartMenu } from "@/range/components/marked-part-menu";

export function PreviewToolbar({
	onToggleFullscreen,
}: {
	onToggleFullscreen: () => void;
}) {
	const fullscreenKey = useShortcutLabel("toggle-fullscreen-preview");
	const scopesOpen = useScopesStore((state) => state.open);
	const toggleScopes = useScopesStore((state) => state.toggle);
	const scopesKey = useShortcutLabel("toggle-scopes");
	useActionHandler("toggle-scopes", toggleScopes, undefined);
	useShuttleKeys();
	return (
		<div className="grid grid-cols-[1fr_auto_1fr] items-center px-3.5 py-2" data-testid="transport">
			<div className="flex items-center">
				<TimecodeDisplay />
				<SpeedBadge />
			</div>
			<TransportButtons />
			<div className="flex items-center gap-1 justify-self-end">
				<MarkedPartMenu />
				<LoopButton />
				<ZoomSelect />
				{/* v0.4.0 */}
				{/* <GridPopover>
					<Button
						variant={activeGuideDefinition ? "secondary" : "text"}
						size="icon"
					>
						{activeGuideDefinition ? (
							activeGuideDefinition.renderTriggerIcon()
						) : (
							<HugeiconsIcon icon={GridTableIcon} />
						)}
					</Button>
				</GridPopover> */}
				<Button
					variant={scopesOpen ? "secondary" : "ghost"}
					size="icon"
					onClick={toggleScopes}
					title={withKey("Scopes: waveform, vectorscope, histogram", scopesKey)}
					aria-label="Scopes"
					aria-pressed={scopesOpen}
				>
					<HugeiconsIcon icon={ChartHistogramIcon} />
				</Button>
				<Button
					variant="ghost"
					size="icon"
					onClick={onToggleFullscreen}
					title={withKey("Full screen", fullscreenKey)}
					aria-label="Full screen"
				>
					<HugeiconsIcon icon={FullScreenIcon} />
				</Button>
			</div>
		</div>
	);
}

function TimecodeDisplay() {
	const editor = useEditor();
	const totalDuration = useEditor((e) => e.timeline.getTotalDuration());
	const fps = useEditor((e) => e.project.getActive().settings.fps);
	const [currentTime, setCurrentTime] = useState<MediaTime>(() =>
		editor.playback.getCurrentTime(),
	);

	useEffect(() => {
		const unsubscribeUpdate = editor.playback.onUpdate(setCurrentTime);
		const unsubscribeSeek = editor.playback.onSeek(setCurrentTime);
		return () => {
			unsubscribeUpdate();
			unsubscribeSeek();
		};
	}, [editor.playback]);

	return (
		<div className="flex items-center">
			<EditableTimecode
				time={currentTime}
				duration={totalDuration}
				format="HH:MM:SS:FF"
				fps={fps}
				onTimeChange={({ time }) => editor.playback.seek({ time })}
				className="tabular text-center font-sans text-[0.8rem] font-semibold"
			/>
			<span className="text-muted-foreground/60 px-1.5 text-xs">/</span>
			<span className="tabular text-muted-foreground text-[0.8rem]">
				{formatTimecode({
					time: totalDuration,
					format: "HH:MM:SS:FF",
					rate: fps,
				})}
			</span>
		</div>
	);
}

function ZoomSelect() {
	const { isAtFit, zoomPercent, fitToScreen, setViewportPercent } =
		usePreviewViewport();

	const displayLabel = isAtFit ? "Fit" : `${zoomPercent}%`;

	const onValueChange = (value: string) => {
		if (value === "fit") {
			fitToScreen();
		} else {
			setViewportPercent({ percent: Number(value) });
		}
	};

	return (
		<Select
			value={isAtFit ? "fit" : String(zoomPercent)}
			onValueChange={onValueChange}
		>
			<SelectTrigger className="tabular mr-1 rounded-full" aria-label="Viewer zoom">{displayLabel}</SelectTrigger>
			<SelectContent>
				<SelectItem value="fit">Fit</SelectItem>
				<SelectSeparator />
				{PREVIEW_ZOOM_PRESETS.map((preset) => (
					<SelectItem key={preset} value={String(preset)}>
						{preset}%
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

function withKey(label: string, key: string) {
	return key ? `${label} (${key})` : label;
}

function TransportButtons() {
	const isPlaying = useEditor((e) => e.playback.getIsPlaying());
	const playKey = useShortcutLabel("toggle-play");
	const backKey = useShortcutLabel("frame-step-backward");
	const forwardKey = useShortcutLabel("frame-step-forward");

	return (
		<div className="flex items-center gap-1">
			<MarkButton side="in" />
			<Button variant="ghost" size="icon" onClick={() => invokeAction("goto-start")} title="Go to start" aria-label="Go to start">
				<HugeiconsIcon icon={PreviousIcon} />
			</Button>
			<Button variant="ghost" size="icon" onClick={() => invokeAction("frame-step-backward")} title={withKey("Back one frame", backKey)} aria-label="Back one frame">
				<HugeiconsIcon icon={ArrowLeft01Icon} />
			</Button>
			<Button
				variant="ghost"
				size="icon"
				className="bg-foreground text-background hover:bg-foreground/85 mx-1 size-9 [&_svg]:size-[1.15rem]"
				onClick={() => invokeAction("toggle-play")}
				title={withKey(isPlaying ? "Pause" : "Play", playKey)}
				aria-label={isPlaying ? "Pause" : "Play"}
			>
				{isPlaying ? <PauseSolid /> : <PlaySolid />}
			</Button>
			<Button variant="ghost" size="icon" onClick={() => invokeAction("frame-step-forward")} title={withKey("Forward one frame", forwardKey)} aria-label="Forward one frame">
				<HugeiconsIcon icon={ArrowRight01Icon} />
			</Button>
			<Button variant="ghost" size="icon" onClick={() => invokeAction("goto-end")} title="Go to end" aria-label="Go to end">
				<HugeiconsIcon icon={NextIcon} />
			</Button>
			<MarkButton side="out" />
		</div>
	);
}

function PlaySolid() {
	return (
		<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
			<path d="M6.2 3.9c0-1 1.1-1.6 2-1.1l8.1 5.9c.8.5.8 1.7 0 2.2l-8.1 5.9c-.9.5-2-.1-2-1.1V3.9Z" />
		</svg>
	);
}

function PauseSolid() {
	return (
		<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
			<rect x="4.6" y="3" width="4" height="14" rx="1.5" />
			<rect x="11.4" y="3" width="4" height="14" rx="1.5" />
		</svg>
	);

}
