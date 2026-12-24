"use client";

import { ScrollArea } from "@/components/ui/scroll-area";
import {
	ArrowRight02Icon,
	ArrowShrink01Icon,
	Delete02Icon,
	MagicWand05Icon,
	MusicNote03Icon,
	SquareLock01Icon,
	SquareUnlock01Icon,
	TaskAdd02Icon,
	TextIcon,
	ViewIcon,
	ViewOffSlashIcon,
	VolumeHighIcon,
	VolumeOffIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { OcShapesIcon, OcVideoIcon } from "@/components/icons";
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { useTimelineZoom } from "@/timeline/hooks/use-timeline-zoom";
import {
	memo,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	type ReactNode,
} from "react";
import { useContainerSize } from "@/hooks/use-container-size";
import type { MediaTime } from "@/wasm";
import type { ElementDragView, DropTarget } from "@/timeline";
import { TimelineTrackContent } from "./timeline-track";
import { TimelinePlayhead } from "./timeline-playhead";
import { TimelineSkimLine } from "./timeline-skim-line";
import { SelectionBox } from "@/selection/selection-box";
import { useBoxSelect } from "@/selection/hooks/use-box-select";
import { SnapIndicator } from "./snap-indicator";
import type { SnapPoint } from "@/timeline/snapping";
import type { TimelineElement, TimelineTrack } from "@/timeline";
import type { MediaAsset } from "@/media/types";
import {
	TIMELINE_SCROLLBAR_SIZE_PX,
	TIMELINE_CONTENT_TOP_PADDING_PX,
	TIMELINE_TRACK_GAP_PX,
	TIMELINE_TRACK_LABELS_COLUMN_WIDTH_PX,
	KEYFRAME_LANE_HEIGHT_PX,
} from "./layout";
import { useElementInteraction } from "@/timeline/hooks/element/use-element-interaction";
import {
	canTrackHaveAudio,
	canTrackBeHidden,
	findTrackInSceneTracks,
	hasMediaId,
	getTimelineZoomMin,
	getTimelineZoomToFit,
	getTimelinePaddingPx,
} from "@/timeline";
import { timelineTimeToPixels } from "@/timeline/pixel-utils";
import {
	getTrackHeight,
	getCumulativeHeightBefore,
	getTotalTracksHeight,
} from "./track-layout";
import { SELECTED_TRACK_ROW_CLASS } from "./theme";
import {
	computeTrackExpansionHeight,
	getTrackExpandedRows,
	getPropertyLabel,
	type ExpandedRow,
} from "./expanded-layout";
import { TimelineToolbar } from "./timeline-toolbar";
import { useElementSelection } from "@/timeline/hooks/element/use-element-selection";
import { useTimelineSeek } from "@/timeline/hooks/use-timeline-seek";
import { useTimelineDragDrop } from "@/timeline/hooks/use-timeline-drag-drop";
import { TimelineRuler } from "./timeline-ruler";
import {
	TimelineBookmarksRow,
	useBookmarkDrag,
} from "@/timeline/bookmarks/index";
import { useEdgeAutoScroll } from "@/timeline/hooks/use-edge-auto-scroll";
import { useInitialScrollBottom } from "@/timeline/hooks/use-initial-scroll-bottom";
import { useTimelineResize } from "@/timeline/hooks/use-timeline-resize";
import { useTimelineStore } from "@/timeline/timeline-store";
import { useEditor } from "@/editor/use-editor";
import { isWheelNotch, SmoothScroll } from "@/timeline/controllers/smooth-scroll";
import { TimelineView, TimelineViewProvider } from "@/timeline/timeline-view";
import { useStableCallback } from "@/hooks/use-stable-callback";
import { closeGaps, lockTrack, selectAfterPlayhead } from "@/editing/actions";
import { attempt } from "@/editing/components/attempt";
import { PasteSettingsDialog } from "@/editing/components/paste-settings-dialog";
import { ReplaceClipDialog } from "@/editing/components/replace-clip-dialog";
import { useTrimCursor } from "@/editing/hooks/use-trim-cursor";
import { ClipMenuItems } from "./clip-menu";
import { useTimelinePlayhead } from "@/timeline/hooks/use-timeline-playhead";
import { DragLine } from "./drag-line";
import { invokeAction } from "@/actions";
import { useActionHandler } from "@/actions/use-action-handler";
import { TIMELINE_ZOOM_BUTTON_FACTOR } from "./interaction";
import { resolveTimelineElementIntersections } from "./selection-hit-testing";
import { cn } from "@/utils/ui";

/** How much one wheel step may zoom, and how gently. */
const WHEEL_ZOOM_MAX_PX = 60;
const WHEEL_ZOOM_SOFTNESS_PX = 280;
const TRACKS_CONTAINER_MAX_HEIGHT = 800;
const FALLBACK_CONTAINER_WIDTH = 1000;
const TRACKS_CONTAINER_HEIGHT = { min: 0, max: TRACKS_CONTAINER_MAX_HEIGHT };
const TRACK_ICONS: Record<TimelineTrack["type"], ReactNode> = {
	video: <OcVideoIcon className="text-muted-foreground size-4 shrink-0" />,
	text: (
		<HugeiconsIcon
			icon={TextIcon}
			className="text-muted-foreground size-4 shrink-0"
		/>
	),
	audio: (
		<HugeiconsIcon
			icon={MusicNote03Icon}
			className="text-muted-foreground size-4 shrink-0"
		/>
	),
	graphic: <OcShapesIcon className="text-muted-foreground size-4 shrink-0" />,
	effect: (
		<HugeiconsIcon
			icon={MagicWand05Icon}
			className="text-muted-foreground size-4 shrink-0"
		/>
	),
};

export function Timeline() {
	const snappingEnabled = useTimelineStore((s) => s.snappingEnabled);
	const {
		selectedElements,
		clearElementSelection,
		setElementSelection,
		mergeElementsIntoSelection,
	} = useElementSelection();
	const editor = useEditor();
	const timeline = editor.timeline;
	const scene = useEditor((currentEditor) =>
		currentEditor.scenes.getActiveSceneOrNull(),
	);
	const tracks = useMemo<TimelineTrack[]>(
		() =>
			scene
				? [...scene.tracks.overlay, scene.tracks.main, ...scene.tracks.audio]
				: [],
		[scene],
	);
	const mainTrackId = scene?.tracks.main.id ?? null;
	const seek = (time: MediaTime) => editor.playback.seek({ time });

	const timelineRef = useRef<HTMLDivElement>(null);
	const timelineHeaderRef = useRef<HTMLDivElement>(null);
	const rulerRef = useRef<HTMLDivElement>(null);
	const rulerScrollRef = useRef<HTMLDivElement>(null);
	const tracksContainerRef = useRef<HTMLDivElement>(null);
	const tracksScrollRef = useRef<HTMLDivElement>(null);
	const trackLabelsRef = useRef<HTMLDivElement>(null);
	const playheadRef = useRef<HTMLDivElement>(null);
	const trackLabelsScrollRef = useRef<HTMLDivElement>(null);

	const [currentSnapPoint, setCurrentSnapPoint] = useState<SnapPoint | null>(
		null,
	);
	const [view] = useState(() => new TimelineView());
	useLayoutEffect(() => (tracksScrollRef.current ? view.attach(tracksScrollRef.current) : undefined), [view]);
	const { width: tracksContainerWidth } = useContainerSize({
		containerRef: tracksContainerRef,
	});
	const { height: timelineHeaderHeightValue } = useContainerSize({
		containerRef: timelineHeaderRef,
	});
	const { width: tracksViewportWidth } = useContainerSize({ containerRef: tracksScrollRef });

	const handleSnapPointChange = useCallback((snapPoint: SnapPoint | null) => {
		setCurrentSnapPoint(snapPoint);
	}, []);

	const timelineDuration = timeline.getTotalDuration() || 0;
	const containerWidth = tracksContainerWidth || FALLBACK_CONTAINER_WIDTH;
	const minZoomLevel = getTimelineZoomMin({
		duration: timelineDuration,
		containerWidth,
	});

	const savedViewState = editor.project.getTimelineViewState();

	const { zoomLevel, setZoomLevel, glideTo, saveScrollPosition } =
		useTimelineZoom({
			view,
			containerRef: timelineRef,
			minZoom: minZoomLevel,
			initialZoom: savedViewState?.zoomLevel,
			initialScrollLeft: savedViewState?.scrollLeft,
			initialPlayheadTime: savedViewState?.playheadTime,
			tracksScrollRef,
			rulerScrollRef,
		});
	const { isResizing, handleResizeStart } = useTimelineResize({
		zoomLevel,
		onSnapPointChange: handleSnapPointChange,
	});

	const expandedElementIds = useTimelineStore((s) => s.expandedElementIds);

	const getTrackExpansionHeight = useCallback(
		(trackIndex: number) => {
			const track = tracks[trackIndex];
			if (!track) return 0;
			return computeTrackExpansionHeight({ track, expandedElementIds });
		},
		[tracks, expandedElementIds],
	);

	// Pushes tracks scroll position to the two overflow:hidden followers
	// (ruler and track labels). Called from the wheel handler (before paint,
	// zero lag) and from onScroll on the tracks area (covers scrollbar drag).
	const syncFollowers = useCallback(() => {
		const tracks = tracksScrollRef.current;
		if (!tracks) return;
		view.update();
		saveScrollPosition();
		if (rulerScrollRef.current) {
			rulerScrollRef.current.scrollLeft = tracks.scrollLeft;
		}
		if (trackLabelsScrollRef.current) {
			trackLabelsScrollRef.current.scrollTop = tracks.scrollTop;
		}
	}, [saveScrollPosition, view]);

	const fitTimeline = () => {
		glideTo(getTimelineZoomToFit({ duration: timelineDuration, containerWidth }), {
			anchor: { seconds: 0, x: 0 },
		});
	};
	useActionHandler(
		"timeline-zoom-in",
		() => glideTo((previous) => previous * TIMELINE_ZOOM_BUTTON_FACTOR),
		undefined,
	);
	useActionHandler(
		"timeline-zoom-out",
		() => glideTo((previous) => previous / TIMELINE_ZOOM_BUTTON_FACTOR),
		undefined,
	);
	useActionHandler("timeline-zoom-fit", fitTimeline, undefined);

	// One non-passive capture listener owns all wheel input: nothing inside the
	// timeline may scroll or zoom the page on its own.
	useEffect(() => {
		const container = timelineRef.current;
		if (!container) return;
		const scroll = new SmoothScroll({
			getElement: () => tracksScrollRef.current,
			onMove: syncFollowers,
		});

		const onWheel = (event: WheelEvent) => {
			event.preventDefault();
			const scale = event.deltaMode === 1 ? 16 : 1;
			const x = event.deltaX * scale;
			const y = event.deltaY * scale;

			if (event.ctrlKey || event.metaKey) {
				scroll.stop();
				const step = Math.sign(y) * Math.min(Math.abs(y), WHEEL_ZOOM_MAX_PX);
				glideTo((zoom) => zoom * Math.exp(-step / WHEEL_ZOOM_SOFTNESS_PX), { clientX: event.clientX });
				return;
			}

			const tracks = tracksScrollRef.current;
			if (!tracks) return;
			const isGliding = isWheelNotch(event);
			// With every track in view a plain wheel has only one way to go.
			const hasMoreTracks = tracks.scrollHeight > tracks.clientHeight + 1;
			if (event.shiftKey || !hasMoreTracks || Math.abs(x) > Math.abs(y)) {
				scroll.by({ x: Math.abs(x) > Math.abs(y) ? x : y, y: 0, isGliding });
			} else {
				scroll.by({ x: 0, y, isGliding });
			}
		};

		container.addEventListener("wheel", onWheel, { passive: false, capture: true });
		return () => {
			container.removeEventListener("wheel", onWheel, { capture: true });
			scroll.stop();
		};
	}, [glideTo, syncFollowers]);

	useInitialScrollBottom({
		tracksScrollRef,
		trackLabelsScrollRef,
		onAfterScroll: saveScrollPosition,
		isReady: tracks.length > 0,
	});

	const { dragView, isTrimming, handleElementMouseDown, handleElementClick } =
		useElementInteraction({
		zoomLevel,
		tracksContainerRef,
		tracksScrollRef,
		snappingEnabled,
		onSnapPointChange: handleSnapPointChange,
	});
	const isElementDragging = dragView.kind === "dragging";
	const sectionRef = useRef<HTMLElement>(null);
	useTrimCursor({ timelineRef: sectionRef, isTrimming });

	const {
		dragState: bookmarkDragState,
		handleBookmarkMouseDown,
		lastMouseXRef: bookmarkLastMouseXRef,
	} = useBookmarkDrag({
		zoomLevel,
		scrollRef: tracksScrollRef,
		snappingEnabled,
		onSnapPointChange: handleSnapPointChange,
	});

	const { handleRulerMouseDown: handlePlayheadRulerMouseDown } =
		useTimelinePlayhead({
			view,
			zoomLevel,
			rulerRef,
			rulerScrollRef,
			tracksScrollRef,
			playheadRef,
		});

	const { isDragOver, dropTarget, dragProps } = useTimelineDragDrop({
		containerRef: tracksContainerRef,
		tracksScrollRef,
		zoomLevel,
	});

	const {
		selectionBox,
		handleMouseDown: handleSelectionMouseDown,
		isSelecting,
		shouldIgnoreClick,
	} = useBoxSelect({
		containerRef: tracksContainerRef,
		selectedIds: selectedElements,
		anchorId: null,
		getIsAdditiveSelection: (event) =>
			event.shiftKey || event.ctrlKey || event.metaKey,
		resolveIntersections: ({ startPos, currentPos }) => {
			if (!tracksContainerRef.current) {
				return [];
			}

			return resolveTimelineElementIntersections({
				container: tracksContainerRef.current,
				scrollContainer: tracksScrollRef.current,
				tracks,
				zoomLevel,
				startPos,
				currentPos,
			});
		},
		onSelectionChange: ({ intersectedIds, isAdditive }) => {
			if (isAdditive) {
				mergeElementsIntoSelection({ elements: intersectedIds });
			} else {
				setElementSelection({ elements: intersectedIds });
			}
		},
	});

	const contentWidth = timelineTimeToPixels({
		time: timelineDuration,
		zoomLevel,
	});
	const paddingPx = getTimelinePaddingPx({
		containerWidth,
		zoomLevel,
		minZoom: minZoomLevel,
	});
	const dynamicTimelineWidth = Math.max(
		contentWidth + paddingPx,
		containerWidth,
	);
	const hasHorizontalScrollbar =
		dynamicTimelineWidth > (tracksViewportWidth || containerWidth);

	useEdgeAutoScroll({
		isActive: bookmarkDragState.isDragging,
		getMouseClientX: () => bookmarkLastMouseXRef.current,
		rulerScrollRef,
		tracksScrollRef,
		contentWidth: dynamicTimelineWidth,
	});

	useEdgeAutoScroll({
		isActive: isElementDragging,
		getMouseClientX: () =>
			dragView.kind === "dragging" ? dragView.currentMouseX : 0,
		rulerScrollRef,
		tracksScrollRef,
		contentWidth: dynamicTimelineWidth,
	});

	const showSnapIndicator =
		snappingEnabled &&
		currentSnapPoint !== null &&
		(isElementDragging || isTrimming || bookmarkDragState.isDragging || isResizing);

	const {
		handleTracksMouseDown,
		handleTracksClick,
		handleRulerMouseDown,
		handleRulerClick,
	} = useTimelineSeek({
		playheadRef,
		trackLabelsRef,
		rulerScrollRef,
		tracksScrollRef,
		zoomLevel,
		duration: timeline.getTotalDuration(),
		isSelecting,
		clearSelectedElements: clearElementSelection,
		seek,
	});

	const timelineHeaderHeight =
		timelineHeaderHeightValue + TIMELINE_CONTENT_TOP_PADDING_PX;

	const handleRowMouseDown = useStableCallback((event: React.MouseEvent) => {
		handleSelectionMouseDown(event);
		handleTracksMouseDown(event);
	});
	const handleRowMouseUp = useStableCallback(handleTracksClick);
	const shouldRowIgnoreClick = useStableCallback(shouldIgnoreClick);

	return (
		<TimelineViewProvider value={view}>
		<section
			ref={sectionRef}
			className={cn(
				"panel relative flex h-full flex-col overflow-hidden",
				isTrimming && "[&_*]:[cursor:var(--trim-cursor)]!",
			)}
			{...dragProps}
			aria-label="Timeline"
		>
			<TimelineToolbar
				zoomLevel={zoomLevel}
				minZoom={minZoomLevel}
				onZoomChange={setZoomLevel}
				onZoomStep={(factor) => glideTo((previous) => previous * factor)}
				onFit={fitTimeline}
			/>

			<div className="relative flex flex-1 overflow-hidden" ref={timelineRef}>
				<TrackLabelsPanel
					trackLabelsRef={trackLabelsRef}
					trackLabelsScrollRef={trackLabelsScrollRef}
					timelineHeaderHeight={timelineHeaderHeight}
					hasHorizontalScrollbar={hasHorizontalScrollbar}
					getTrackExpansionHeight={getTrackExpansionHeight}
				/>

				<div
					className="relative isolate flex flex-1 flex-col overflow-hidden"
					ref={tracksContainerRef}
				>
					<SelectionBox
						bounds={selectionBox?.bounds ?? null}
					/>
					<DragLine
						dropTarget={dropTarget}
						tracks={tracks}
						isVisible={isDragOver && !dropTarget?.targetElement}
						headerHeight={timelineHeaderHeight}
					/>
					<DragLine
						dropTarget={isElementDragging ? dragView.dropTarget : null}
						tracks={tracks}
						isVisible={isElementDragging}
						headerHeight={timelineHeaderHeight}
					/>

					<div ref={rulerScrollRef} className="shrink-0 overflow-hidden">
						<div
							ref={timelineHeaderRef}
							className="flex flex-col"
							style={{ width: `${dynamicTimelineWidth}px` }}
						>
							<TimelineRuler
								zoomLevel={zoomLevel}
								dynamicTimelineWidth={dynamicTimelineWidth}
								rulerRef={rulerRef}
								handleTimelineContentClick={handleRulerClick}
								handleRulerTrackingMouseDown={handleRulerMouseDown}
								handleRulerMouseDown={handlePlayheadRulerMouseDown}
							/>
							<TimelineBookmarksRow
								zoomLevel={zoomLevel}
								dynamicTimelineWidth={dynamicTimelineWidth}
								dragState={bookmarkDragState}
								onBookmarkMouseDown={handleBookmarkMouseDown}
								handleTimelineContentClick={handleRulerClick}
								handleRulerTrackingMouseDown={handleRulerMouseDown}
								handleRulerMouseDown={handlePlayheadRulerMouseDown}
							/>
						</div>
					</div>

					<ScrollArea
						className="flex-1"
						ref={tracksScrollRef}
						onScroll={syncFollowers}
					>
						<div
							className="flex min-h-full flex-col"
							style={{ width: `${dynamicTimelineWidth}px` }}
						>
							{/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- spatial gesture surface (tracks container background); direct-target clicks here originate box-select or clear selection. Keyboard control is global timeline shortcuts. */}
							<div
								className="relative shrink-0"
								style={{
									height: `${
										Math.max(
											TRACKS_CONTAINER_HEIGHT.min,
											Math.min(
												TRACKS_CONTAINER_HEIGHT.max,
												getTotalTracksHeight({
													tracks,
													getExtraHeight: getTrackExpansionHeight,
												}),
											),
										) + TIMELINE_CONTENT_TOP_PADDING_PX
									}px`,
								}}
								onMouseDown={(event) => {
									const isDirectTarget = event.target === event.currentTarget;
									if (!isDirectTarget) return;
									event.stopPropagation();
									handleTracksMouseDown(event);
									handleSelectionMouseDown(event);
								}}
								onClick={(event) => {
									const isDirectTarget = event.target === event.currentTarget;
									if (!isDirectTarget) return;
									event.stopPropagation();
									handleTracksClick(event);
								}}
							>
								{tracks.length > 0 && (
									<TimelineTrackRows
										mainTrackId={mainTrackId}
										zoomLevel={zoomLevel}
										dragView={dragView}
										onResizeStart={handleResizeStart}
										onElementMouseDown={handleElementMouseDown}
										onElementClick={handleElementClick}
										onTrackMouseDown={handleRowMouseDown}
										onTrackMouseUp={handleRowMouseUp}
										shouldIgnoreClick={shouldRowIgnoreClick}
										isDragOver={isDragOver}
										dropTarget={dropTarget}
									/>
								)}
							</div>
							<TimelineGutter
								onMouseDown={(event) => {
									handleTracksMouseDown(event);
									handleSelectionMouseDown(event);
								}}
								onClick={handleTracksClick}
							/>
						</div>
					</ScrollArea>

					<TimelineSkimLine
						areaRef={tracksContainerRef}
						tracksScrollRef={tracksScrollRef}
						zoomLevel={zoomLevel}
					/>

					<TimelinePlayhead
						zoomLevel={zoomLevel}
						hasHorizontalScrollbar={hasHorizontalScrollbar}
						rulerRef={rulerRef}
						rulerScrollRef={rulerScrollRef}
						tracksScrollRef={tracksScrollRef}
						timelineRef={timelineRef}
						playheadRef={playheadRef}
						isSnappingToPlayhead={
							showSnapIndicator && currentSnapPoint?.type === "playhead"
						}
					/>
				</div>
				<SnapIndicator
					snapPoint={currentSnapPoint}
					zoomLevel={zoomLevel}
					timelineRef={timelineRef}
					tracksScrollRef={tracksScrollRef}
					isVisible={showSnapIndicator}
				/>
			</div>
		</section>
		<PasteSettingsDialog />
		<ReplaceClipDialog />
		</TimelineViewProvider>
	);
}

const TrackLabelsPanel = memo(function TrackLabelsPanel({
	trackLabelsRef,
	trackLabelsScrollRef,
	timelineHeaderHeight,
	hasHorizontalScrollbar,
	getTrackExpansionHeight,
}: {
	trackLabelsRef: React.RefObject<HTMLDivElement | null>;
	trackLabelsScrollRef: React.RefObject<HTMLDivElement | null>;
	timelineHeaderHeight: number;
	hasHorizontalScrollbar: boolean;
	getTrackExpansionHeight: (trackIndex: number) => number;
}) {
	const editor = useEditor();
	const scene = useEditor((e) => e.scenes.getActiveSceneOrNull());
	const tracks = useMemo<TimelineTrack[]>(
		() =>
			scene
				? [...scene.tracks.overlay, scene.tracks.main, ...scene.tracks.audio]
				: [],
		[scene],
	);
	const { selectedElements } = useElementSelection();
	const tracksWithSelection = useMemo(
		() => new Set(selectedElements.map((el) => el.trackId)),
		[selectedElements],
	);

	const expandedElementIds = useTimelineStore((s) => s.expandedElementIds);
	const trackExpandedRowsMap = useMemo(
		() =>
			tracks.map((track) =>
				getTrackExpandedRows({ track, expandedElementIds }),
			),
		[tracks, expandedElementIds],
	);

	return (
		<div
			className="flex shrink-0 flex-col"
			style={{ width: `${TIMELINE_TRACK_LABELS_COLUMN_WIDTH_PX}px` }}
		>
			<div
				className="shrink-0"
				style={{ height: timelineHeaderHeight || 48 }}
			/>
			<div ref={trackLabelsRef} className="flex-1 overflow-hidden">
				<div ref={trackLabelsScrollRef} className="size-full overflow-hidden">
					{tracks.length > 0 && (
						<div
							className="flex flex-col"
							style={{ gap: `${TIMELINE_TRACK_GAP_PX}px` }}
						>
							{tracks.map((track, index) => {
								const expandedRows = trackExpandedRowsMap[index];
								const baseHeight = getTrackHeight({ type: track.type });

								return (
									<div
										key={track.id}
										className={cn(
											"group flex flex-col",
											tracksWithSelection.has(track.id) &&
												SELECTED_TRACK_ROW_CLASS,
										)}
										style={{
											height: `${baseHeight + getTrackExpansionHeight(index)}px`,
										}}
									>
										<div
											className="flex shrink-0 items-center justify-end gap-2 px-3"
											style={{ height: `${baseHeight}px` }}
										>
											<LockToggle
												track={track}
												onClick={() => attempt(() => lockTrack({ editor, trackId: track.id }))}
											/>
											{canTrackHaveAudio(track) && (
												<TrackToggleIcon
													isOff={track.muted}
													icons={{
														on: VolumeHighIcon,
														off: VolumeOffIcon,
													}}
													onClick={() =>
														editor.timeline.toggleTrackMute({
															trackId: track.id,
														})
													}
												/>
											)}
											{canTrackBeHidden(track) && (
												<TrackToggleIcon
													isOff={track.hidden}
													icons={{
														on: ViewIcon,
														off: ViewOffSlashIcon,
													}}
													onClick={() =>
														editor.timeline.toggleTrackVisibility({
															trackId: track.id,
														})
													}
												/>
											)}
											<TrackIcon track={track} />
										</div>
										{expandedRows.length > 0 && (
											<PropertyTree rows={expandedRows} />
										)}
									</div>
								);
							})}
						</div>
					)}
				</div>
			</div>
			<div
				className="shrink-0"
				style={{
					height: hasHorizontalScrollbar ? TIMELINE_SCROLLBAR_SIZE_PX : 0,
				}}
			/>
		</div>
	);
});

/** The mouse goes through the clips of a locked track to the track itself, as if it were empty. */
const LOCKED_TRACK_ROW_CLASS =
	"[&_[data-element-id]]:pointer-events-none [&_[data-element-id]]:opacity-60 [&_[data-element-id]_*]:pointer-events-none!";

function TimelineTrackRows({
	mainTrackId,
	zoomLevel,
	dragView,
	onResizeStart,
	onElementMouseDown,
	onElementClick,
	onTrackMouseDown,
	onTrackMouseUp,
	shouldIgnoreClick,
	isDragOver,
	dropTarget,
}: {
	mainTrackId: string | null;
	zoomLevel: number;
	dragView: ElementDragView;
	onResizeStart: React.ComponentProps<
		typeof TimelineTrackContent
	>["onResizeStart"];
	onElementMouseDown: React.ComponentProps<
		typeof TimelineTrackContent
	>["onElementMouseDown"];
	onElementClick: React.ComponentProps<
		typeof TimelineTrackContent
	>["onElementClick"];
	onTrackMouseDown: (event: React.MouseEvent) => void;
	onTrackMouseUp: (event: React.MouseEvent) => void;
	shouldIgnoreClick: () => boolean;
	isDragOver: boolean;
	dropTarget: DropTarget | null;
}) {
	const scene = useEditor((e) => e.scenes.getActiveSceneOrNull());
	const tracks = useMemo<TimelineTrack[]>(
		() =>
			scene
				? [...scene.tracks.overlay, scene.tracks.main, ...scene.tracks.audio]
				: [],
		[scene],
	);
	const { selectedElements } = useElementSelection();
	const tracksWithSelection = useMemo(
		() => new Set(selectedElements.map((el) => el.trackId)),
		[selectedElements],
	);
	const selectedIds = useMemo(
		() => new Set(selectedElements.map((el) => el.elementId)),
		[selectedElements],
	);
	const mediaAssets = useEditor((e) => e.media.getAssets());
	const mediaById = useMemo(
		() => new Map(mediaAssets.map((asset) => [asset.id, asset])),
		[mediaAssets],
	);
	const previewTracks = useEditor((e) => e.timeline.getPreviewTracks());

	const expandedElementIds = useTimelineStore((s) => s.expandedElementIds);

	const getTrackExpansionHeight = useCallback(
		(trackIndex: number) => {
			const track = tracks[trackIndex];
			if (!track) return 0;
			return computeTrackExpansionHeight({ track, expandedElementIds });
		},
		[tracks, expandedElementIds],
	);

	const draggingElementIds = useMemo(
		() =>
			dragView.kind === "dragging"
			? dragView.memberTimeOffsets
			: (null as ReadonlyMap<string, MediaTime> | null),
		[dragView],
	);
	const sortedTracks = useMemo(() => {
		if (!draggingElementIds)
			return tracks.map((track, index) => ({ track, index }));
		return [...tracks]
			.map((track, index) => ({ track, index }))
			.sort((a, b) => {
				const aHasDragged = a.track.elements.some((element) =>
					draggingElementIds.has(element.id),
				);
				const bHasDragged = b.track.elements.some((element) =>
					draggingElementIds.has(element.id),
				);
				if (aHasDragged) return 1;
				if (bHasDragged) return -1;
				return 0;
			});
	}, [tracks, draggingElementIds]);

	return (
		<>
			{sortedTracks.map(({ track, index }) => (
				<TrackRowMenu
					key={track.id}
					track={track}
					isMain={track.id === mainTrackId}
					mediaById={mediaById}
					className={cn(
						"track-row absolute right-0 left-0",
						tracksWithSelection.has(track.id) && SELECTED_TRACK_ROW_CLASS,
						track.locked && LOCKED_TRACK_ROW_CLASS,
					)}
					style={{
						top: `${TIMELINE_CONTENT_TOP_PADDING_PX + getCumulativeHeightBefore({ tracks, trackIndex: index, getExtraHeight: getTrackExpansionHeight })}px`,
						height: `${getTrackHeight({ type: track.type }) + getTrackExpansionHeight(index)}px`,
					}}
				>
							<TimelineTrackContent
								track={track}
								previewTrack={
									previewTracks ? findTrackInSceneTracks({ tracks: previewTracks, trackId: track.id }) : null
								}
								mediaById={mediaById}
								selectedIds={selectedIds}
								zoomLevel={zoomLevel}
								dragView={
									dragView.kind === "dragging" &&
									track.elements.some((element) => dragView.memberTimeOffsets.has(element.id))
										? dragView
										: null
								}
								onResizeStart={onResizeStart}
								onElementMouseDown={onElementMouseDown}
								onElementClick={onElementClick}
								onTrackMouseDown={onTrackMouseDown}
								onTrackMouseUp={onTrackMouseUp}
								shouldIgnoreClick={shouldIgnoreClick}
								targetElementId={
									isDragOver
										? (dropTarget?.targetElement?.elementId ?? null)
										: null
								}
							/>
				</TrackRowMenu>
			))}
		</>
	);
}

/** A track's row and its right-click menu, which is about the clip under the mouse if there is one. */
function TrackRowMenu({
	track,
	isMain,
	mediaById,
	children,
	...rowProps
}: {
	track: TimelineTrack;
	isMain: boolean;
	mediaById: ReadonlyMap<string, MediaAsset>;
	children: ReactNode;
} & Pick<React.ComponentProps<"div">, "className" | "style">) {
	const [clipId, setClipId] = useState<string | null>(null);
	const clip: TimelineElement | undefined = track.elements.find((element) => element.id === clipId);

	return (
		<ContextMenu>
			<ContextMenuTrigger asChild>
				{/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- only notes which clip the menu is for */}
				<div
					{...rowProps}
					onContextMenu={(event) => {
						const target = (event.target as HTMLElement).closest<HTMLElement>("[data-element-id]");
						setClipId(target?.dataset.elementId ?? null);
					}}
				>
					{children}
				</div>
			</ContextMenuTrigger>
			<ContextMenuContent className={clip ? "w-64" : "w-44"}>
				{clip ? (
					<ClipMenuItems
						element={clip}
						track={track}
						mediaAsset={hasMediaId(clip) ? (mediaById.get(clip.mediaId) ?? null) : null}
					/>
				) : (
					<TrackMenuItems track={track} isMain={isMain} />
				)}
			</ContextMenuContent>
		</ContextMenu>
	);
}

function TrackMenuItems({ track, isMain }: { track: TimelineTrack; isMain: boolean }) {
	const editor = useEditor();
	const { timeline } = editor;
	const items = [
		{ label: "Paste", icon: TaskAdd02Icon, run: () => invokeAction("paste-copied") },
		canTrackHaveAudio(track) && {
			label: track.muted ? "Unmute track" : "Mute track",
			icon: VolumeHighIcon,
			run: () => timeline.toggleTrackMute({ trackId: track.id }),
		},
		canTrackBeHidden(track) && {
			label: track.hidden ? "Show track" : "Hide track",
			icon: ViewIcon,
			run: () => timeline.toggleTrackVisibility({ trackId: track.id }),
		},
		!track.locked && track.elements.length > 0 && {
			label: "Select clips after playhead",
			icon: ArrowRight02Icon,
			run: () => attempt(() => selectAfterPlayhead({ editor, trackId: track.id })),
		},
		!track.locked && track.elements.length > 1 && {
			label: "Close gaps",
			icon: ArrowShrink01Icon,
			run: () => attempt(() => closeGaps({ editor, trackId: track.id })),
		},
		{
			label: track.locked ? "Unlock track" : "Lock track",
			icon: track.locked ? SquareUnlock01Icon : SquareLock01Icon,
			run: () => attempt(() => lockTrack({ editor, trackId: track.id })),
		},
		!isMain && !track.locked && {
			label: "Delete track",
			icon: Delete02Icon,
			run: () => timeline.removeTrack({ trackId: track.id }),
			variant: "destructive" as const,
		},
	];
	return items.map(
		(item) =>
			item && (
				<ContextMenuItem
					key={item.label}
					icon={<HugeiconsIcon icon={item.icon} />}
					variant={"variant" in item ? item.variant : undefined}
					onClick={(event: React.MouseEvent) => {
						event.stopPropagation();
						item.run();
					}}
				>
					{item.label}
				</ContextMenuItem>
			),
	);
}

function TimelineGutter({
	onMouseDown,
	onClick,
}: {
	onMouseDown: (event: React.MouseEvent) => void;
	onClick: (event: React.MouseEvent) => void;
}) {
	return (
		// eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- spatial gesture surface (empty space below tracks); clicks here clear selection. Keyboard control is global timeline shortcuts.
		<div className="flex-1" onMouseDown={onMouseDown} onClick={onClick} />
	);
}

function TrackIcon({ track }: { track: TimelineTrack }) {
	return <>{TRACK_ICONS[track.type]}</>;
}

/** Always there on a locked track, on the others under the mouse or the keyboard. */
function LockToggle({ track, onClick }: { track: TimelineTrack; onClick: () => void }) {
	const label = `${track.locked ? "Unlock" : "Lock"} ${track.name}`;
	return (
		<button
			type="button"
			aria-label={label}
			title={track.locked ? "Unlock track" : "Lock track, so nothing on it changes"}
			onClick={onClick}
			className={cn(
				"focus-visible:ring-ring cursor-pointer rounded-sm outline-hidden focus-visible:ring-1",
				track.locked
					? "text-foreground"
					: "text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
			)}
		>
			<HugeiconsIcon icon={track.locked ? SquareLock01Icon : SquareUnlock01Icon} className="size-4" />
		</button>
	);
}

function TrackToggleIcon({
	isOff,
	icons,
	onClick,
}: {
	isOff: boolean;
	icons: {
		on: IconSvgElement;
		off: IconSvgElement;
	};
	onClick: () => void;
}) {
	return (
		<>
			{isOff ? (
				<HugeiconsIcon
					icon={icons.off}
					className="text-destructive size-4 cursor-pointer"
					onClick={onClick}
				/>
			) : (
				<HugeiconsIcon
					icon={icons.on}
					className="text-muted-foreground size-4 cursor-pointer"
					onClick={onClick}
				/>
			)}
		</>
	);
}

function PropertyTree({ rows }: { rows: ExpandedRow[] }) {
	return (
		<div className="flex flex-col overflow-hidden">
			{rows.map((row) => (
				<div
					key={row.propertyPath}
					className={cn("flex shrink-0 items-center px-3 bg-accent/40")}
					style={{ height: `${KEYFRAME_LANE_HEIGHT_PX}px` }}
				>
					<span className="text-muted-foreground truncate text-xs leading-none">
						{getPropertyLabel(row.propertyPath)}
					</span>
				</div>
			))}
		</div>
	);
}
