import { useEditor } from "@/editor/use-editor";
import { useElementSelection } from "@/timeline/hooks/element/use-element-selection";
import {
	TooltipProvider,
	Tooltip,
	TooltipTrigger,
	TooltipContent,
} from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import {
	SplitButton,
	SplitButtonLeft,
	SplitButtonRight,
	SplitButtonSeparator,
} from "@/components/ui/split-button";
import { Slider } from "@/components/ui/slider";
import { ReframePopover } from "@/reframe/components/reframe-popover";
import { TIMELINE_ZOOM_BUTTON_FACTOR } from "./interaction";
import { sliderToZoom, zoomToSlider } from "@/timeline/zoom-utils";
import { ScenesView } from "@/components/editor/scenes-view";
import { type TActionWithOptionalArgs, invokeAction } from "@/actions";
import {
	canToggleSourceAudio,
	getSourceAudioActionLabel,
	isSourceAudioSeparated,
} from "@/timeline/audio-separation";
import { hasMediaId } from "@/timeline";
import { cn } from "@/utils/ui";
import { useTimelineStore } from "@/timeline/timeline-store";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
	Bookmark02Icon,
	Delete02Icon,
	ScissorIcon,
	Undo02Icon,
	Redo02Icon,
	FitToScreenIcon,
	MagnetIcon,
	SearchAddIcon,
	SearchMinusIcon,
	Copy01Icon,
	AlignLeftIcon,
	AlignRightIcon,
	Link02Icon,
	Layers01Icon,
	Chart03Icon,
	Unlink02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { memo } from "react";
import { OcRippleIcon } from "@/components/icons";
import { GraphEditorPopover } from "./graph-editor/popover";
import { useShortcutLabel } from "@/actions/use-shortcut-label";
import { PopoverTrigger } from "@/components/ui/popover";
import { useGraphEditorController } from "./graph-editor/use-controller";
import { BackButton } from "@/nested/components/back-button";
import { RecordButton } from "@/recording";

export function TimelineToolbar({
	zoomLevel,
	minZoom,
	onZoomChange,
	onZoomStep,
	onFit,
}: {
	zoomLevel: number;
	minZoom: number;
	onZoomChange: (zoom: number) => void;
	onZoomStep: (factor: number) => void;
	onFit: () => void;
}) {
	const handleZoom = ({ direction }: { direction: "in" | "out" }) =>
		onZoomStep(direction === "in" ? TIMELINE_ZOOM_BUTTON_FACTOR : 1 / TIMELINE_ZOOM_BUTTON_FACTOR);

	return (
		<ScrollArea className="scrollbar-hidden">
			<div className="flex h-11 items-center justify-between gap-3 px-2.5">
				<ToolbarLeftSection />

				<SceneSelector />

				<ToolbarRightSection
					zoomLevel={zoomLevel}
					minZoom={minZoom}
					onZoomChange={onZoomChange}
					onZoom={handleZoom}
					onFit={onFit}
				/>
			</div>
		</ScrollArea>
	);
}

// Neither of these depends on the zoom, which redraws the bar on every step.
const ToolbarLeftSection = memo(function ToolbarLeftSection() {
	const mediaAssets = useEditor((currentEditor) =>
		currentEditor.media.getAssets(),
	);
	const { selectedElements } = useElementSelection();
	const graphEditor = useGraphEditorController();
	const canUndo = useEditor((e) => e.command.canUndo());
	const canRedo = useEditor((e) => e.command.canRedo());
	const isCurrentlyBookmarked = useEditor((e) =>
		e.scenes.isBookmarked({ time: e.playback.getCurrentTime() }),
	);
	const selectedElement = useEditor((e) =>
		selectedElements.length === 1
			? (e.timeline.getElementsWithTracks({ elements: selectedElements })[0]?.element ?? null)
			: null,
	);
	const selectedMediaAsset = (() => {
		if (!selectedElement) {
			return null;
		}

		if (!hasMediaId(selectedElement)) {
			return null;
		}

		return mediaAssets.find((asset) => asset.id === selectedElement.mediaId) ?? null;
	})();
	const canToggleSelectedSourceAudio =
		!!selectedElement &&
		canToggleSourceAudio(selectedElement, selectedMediaAsset);
	const sourceAudioLabel =
		selectedElement?.type === "video"
			? getSourceAudioActionLabel({
					element: selectedElement,
				})
			: "Extract audio";
	const isSelectedSourceAudioSeparated =
		selectedElement?.type === "video" &&
		isSourceAudioSeparated({
			element: selectedElement,
		});

	const handleAction = ({
		action,
		event,
	}: {
		action: TActionWithOptionalArgs;
		event: React.MouseEvent;
	}) => {
		event.stopPropagation();
		invokeAction(action);
	};

	return (
		<div className="flex items-center gap-1">
			<TooltipProvider delayDuration={500}>
				<ToolbarButton
					icon={<HugeiconsIcon icon={Undo02Icon} />}
					tooltip="Undo"
					action="undo"
					disabled={!canUndo}
					onClick={({ event }) => handleAction({ action: "undo", event })}
				/>

				<ToolbarButton
					icon={<HugeiconsIcon icon={Redo02Icon} />}
					tooltip="Redo"
					action="redo"
					disabled={!canRedo}
					onClick={({ event }) => handleAction({ action: "redo", event })}
				/>

				<div className="bg-border mx-1 h-5 w-px" />

				<ToolbarButton
					icon={<HugeiconsIcon icon={ScissorIcon} />}
					tooltip="Split at playhead"
					action="split"
					onClick={({ event }) => handleAction({ action: "split", event })}
				/>

				<ToolbarButton
					icon={<HugeiconsIcon icon={AlignLeftIcon} />}
					tooltip="Delete left of playhead"
					action="split-left"
					onClick={({ event }) => handleAction({ action: "split-left", event })}
				/>

				<ToolbarButton
					icon={<HugeiconsIcon icon={AlignRightIcon} />}
					tooltip="Delete right of playhead"
					action="split-right"
					onClick={({ event }) =>
						handleAction({ action: "split-right", event })
					}
				/>

				<ToolbarButton
					icon={
						<HugeiconsIcon
							icon={isSelectedSourceAudioSeparated ? Unlink02Icon : Link02Icon}
						/>
					}
					tooltip={sourceAudioLabel}
					action="toggle-source-audio"
					disabled={!canToggleSelectedSourceAudio}
					onClick={({ event }) =>
						handleAction({ action: "toggle-source-audio", event })
					}
				/>

				<ToolbarButton
					icon={<HugeiconsIcon icon={Copy01Icon} />}
					tooltip="Duplicate"
					action="duplicate-selected"
					onClick={({ event }) =>
						handleAction({ action: "duplicate-selected", event })
					}
				/>

				<ToolbarButton
					icon={<HugeiconsIcon icon={Delete02Icon} />}
					tooltip="Delete"
					action="delete-selected"
					onClick={({ event }) =>
						handleAction({ action: "delete-selected", event })
					}
				/>

				<div className="bg-border mx-1 h-5 w-px" />

				<Tooltip>
					<ToolbarButton
						icon={<HugeiconsIcon icon={Bookmark02Icon} />}
						isActive={isCurrentlyBookmarked}
						tooltip={isCurrentlyBookmarked ? "Remove marker" : "Add marker"}
						action="toggle-bookmark"
						onClick={({ event }) =>
							handleAction({ action: "toggle-bookmark", event })
						}
					/>
				</Tooltip>

				<GraphEditorPopover
					open={graphEditor.open}
					onOpenChange={graphEditor.onOpenChange}
					value={
						graphEditor.state.status === "ready"
							? graphEditor.state.cubicBezier
							: null
					}
					message={graphEditor.state.message}
					componentOptions={graphEditor.state.componentOptions}
					activeComponentKey={graphEditor.state.activeComponentKey}
					onActiveComponentKeyChange={graphEditor.onActiveComponentKeyChange}
					onPreviewValue={graphEditor.onPreviewValue}
					onCommitValue={graphEditor.onCommitValue}
					onCancelPreview={graphEditor.onCancelPreview}
				>
					<ToolbarButton
						icon={<HugeiconsIcon icon={Chart03Icon} />}
						tooltip={graphEditor.tooltip}
						disabled={!graphEditor.canOpen}
						buttonWrapper={(button) =>
							graphEditor.canOpen ? (
								<PopoverTrigger asChild>{button}</PopoverTrigger>
							) : (
								button
							)
						}
					/>
				</GraphEditorPopover>

				<RecordButton />
			</TooltipProvider>
		</div>
	);
});

const SceneSelector = memo(function SceneSelector() {
	const name = useEditor((e) => e.scenes.getActiveSceneOrNull()?.name);

	return (
		<div className="flex items-center gap-1.5">
			<BackButton />
			<SplitButton>
				<SplitButtonLeft>{name || "No Scene"}</SplitButtonLeft>
				<SplitButtonSeparator />
				<ScenesView>
					<SplitButtonRight onClick={() => {}}>
						<HugeiconsIcon icon={Layers01Icon} className="size-4" />
					</SplitButtonRight>
				</ScenesView>
			</SplitButton>
			<ReframePopover />
		</div>
	);
});

function ToolbarRightSection({
	zoomLevel,
	minZoom,
	onZoomChange,
	onZoom,
	onFit,
}: {
	zoomLevel: number;
	minZoom: number;
	onZoomChange: (zoom: number) => void;
	onZoom: (options: { direction: "in" | "out" }) => void;
	onFit: () => void;
}) {
	const snappingEnabled = useTimelineStore((s) => s.snappingEnabled);
	const rippleEditingEnabled = useTimelineStore((s) => s.rippleEditingEnabled);
	const toggleSnapping = useTimelineStore((s) => s.toggleSnapping);
	const toggleRippleEditing = useTimelineStore((s) => s.toggleRippleEditing);

	return (
		<div className="flex items-center gap-1">
			<TooltipProvider delayDuration={500}>
				<ToolbarButton
					icon={<HugeiconsIcon icon={MagnetIcon} />}
					isActive={snappingEnabled}
					tooltip="Snapping"
					action="toggle-snapping"
					onClick={() => toggleSnapping()}
				/>

				<ToolbarButton
					icon={<OcRippleIcon size={24} className="scale-110" />}
					isActive={rippleEditingEnabled}
					tooltip="Ripple editing"
					action="toggle-ripple-editing"
					onClick={() => toggleRippleEditing()}
				/>
			</TooltipProvider>

			<div className="bg-border mx-1 h-5 w-px" />

			<div className="flex items-center gap-1">
				<Button
					variant="ghost"
					size="icon"
					aria-label="Zoom out"
					onClick={() => onZoom({ direction: "out" })}
				>
					<HugeiconsIcon icon={SearchMinusIcon} />
				</Button>
				<Slider
					className="w-28"
					aria-label="Timeline zoom"
					value={[zoomToSlider({ zoomLevel, minZoom })]}
					onValueChange={(values) =>
						onZoomChange(sliderToZoom({ sliderPosition: values[0], minZoom }))
					}
					min={0}
					max={1}
					step={0.005}
				/>
				<Button
					variant="ghost"
					size="icon"
					aria-label="Zoom in"
					onClick={() => onZoom({ direction: "in" })}
				>
					<HugeiconsIcon icon={SearchAddIcon} />
				</Button>
				<TooltipProvider delayDuration={500}>
					<ToolbarButton
						icon={<HugeiconsIcon icon={FitToScreenIcon} />}
						tooltip="Fit whole video"
						action="timeline-zoom-fit"
						onClick={() => onFit()}
					/>
				</TooltipProvider>
			</div>
		</div>
	);
}

function ToolbarButton({
	icon,
	tooltip,
	onClick,
	disabled,
	isActive,
	buttonWrapper,
	action,
}: {
	icon: React.ReactNode;
	tooltip: string;
	action?: TActionWithOptionalArgs;
	onClick?: ({ event }: { event: React.MouseEvent }) => void;
	disabled?: boolean;
	isActive?: boolean;
	buttonWrapper?: (button: React.ReactElement) => React.ReactElement;
}) {
	const key = useShortcutLabel(action);
	const button = (
		<Button
			aria-label={tooltip}
			variant={isActive ? "secondary" : "ghost"}
			size="icon"
			disabled={disabled}
			onClick={onClick ? (event) => onClick({ event }) : undefined}
			className={cn(
				"size-7.5",
				!isActive && "text-foreground/85",
				disabled && "cursor-not-allowed opacity-40",
			)}
		>
			{icon}
		</Button>
	);
	const trigger = disabled ? (
		<span className="inline-flex">{button}</span>
	) : buttonWrapper ? (
		buttonWrapper(button)
	) : (
		button
	);

	return (
		<Tooltip delayDuration={200}>
			<TooltipTrigger asChild>{trigger}</TooltipTrigger>
			<TooltipContent>
				{tooltip}
				{key && <kbd className="keycap">{key}</kbd>}
			</TooltipContent>
		</Tooltip>
	);
}
