"use client";

import { KeyframeIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { memo, type ReactNode, useMemo } from "react";
import { invokeAction } from "@/actions";
import { getElementKeyframes } from "@/animation";
import type { ElementKeyframe, SelectedKeyframeRef } from "@/animation/types";
import type { MediaAsset } from "@/media/types";
import { SelectionBox } from "@/selection/selection-box";
import type { SelectionBoxBounds } from "@/selection/types";
import type { TimelineElement as TimelineElementType, TimelineTrack } from "@/timeline";
import {
	canElementBeHidden,
	getTimelinePixelsPerSecond,
	timelineTimeToPixels,
	timelineTimeToSnappedPixels,
} from "@/timeline";
import { useKeyframeBoxSelect } from "@/timeline/hooks/element/use-keyframe-box-select";
import { type KeyframeDragState, useKeyframeDrag } from "@/timeline/hooks/element/use-keyframe-drag";
import { useKeyframeSelection } from "@/timeline/hooks/element/use-keyframe-selection";
import { getTrackTypeForElementType } from "@/timeline/placement/compatibility";
import { useTimelineStore } from "@/timeline/timeline-store";
import { cn } from "@/utils/ui";
import { hasFootage, touchingAt } from "@/editing/clips";
import { labelColor } from "@/editing/labels";
import type { MediaTime } from "@/wasm";
import { ClipContent, type ClipPlace } from "./clip-content";
import { type ExpandedRow, getExpandedRows, getExpansionHeight } from "./expanded-layout";
import { KEYFRAME_LANE_HEIGHT_PX } from "./layout";
import { getTimelineElementClassName } from "./theme";
import { getTrackHeight } from "./track-layout";

const KEYFRAME_INDICATOR_MIN_WIDTH_PX = 40;
const ELEMENT_RING_WIDTH_PX = 1.5;
const LABEL_STRIP_PX = 5;

interface KeyframeIndicator {
	time: MediaTime;
	offsetPx: number;
	keyframes: SelectedKeyframeRef[];
}

function buildKeyframeIndicator({
	keyframe,
	trackId,
	elementId,
	displayedStartTime,
	zoomLevel,
	elementLeft,
}: {
	keyframe: ElementKeyframe;
	trackId: string;
	elementId: string;
	displayedStartTime: MediaTime;
	zoomLevel: number;
	elementLeft: number;
}): {
	time: MediaTime;
	offsetPx: number;
	keyframeRef: SelectedKeyframeRef;
} {
	const keyframeRef = {
		trackId,
		elementId,
		propertyPath: keyframe.propertyPath,
		keyframeId: keyframe.id,
	};
	const keyframeLeft = timelineTimeToSnappedPixels({
		time: displayedStartTime + keyframe.time,
		zoomLevel,
	});
	return {
		time: keyframe.time,
		offsetPx: keyframeLeft - elementLeft,
		keyframeRef,
	};
}

function getKeyframeIndicators({
	keyframes,
	trackId,
	elementId,
	displayedStartTime,
	zoomLevel,
	elementLeft,
	elementWidth,
}: {
	keyframes: ElementKeyframe[];
	trackId: string;
	elementId: string;
	displayedStartTime: MediaTime;
	zoomLevel: number;
	elementLeft: number;
	elementWidth: number;
}): KeyframeIndicator[] {
	if (elementWidth < KEYFRAME_INDICATOR_MIN_WIDTH_PX) {
		return [];
	}

	const keyframesByTime = new Map<MediaTime, KeyframeIndicator>();
	for (const keyframe of keyframes) {
		const indicator = buildKeyframeIndicator({
			keyframe,
			trackId,
			elementId,
			displayedStartTime,
			zoomLevel,
			elementLeft,
		});
		const existingIndicator = keyframesByTime.get(indicator.time);
		if (!existingIndicator) {
			keyframesByTime.set(indicator.time, {
				time: indicator.time,
				offsetPx: indicator.offsetPx,
				keyframes: [indicator.keyframeRef],
			});
			continue;
		}

		existingIndicator.keyframes.push(indicator.keyframeRef);
	}

	return [...keyframesByTime.values()].sort((a, b) => a.time - b.time);
}

export interface ClipHandlers {
	onResizeStart: (params: {
		event: React.MouseEvent;
		element: TimelineElementType;
		track: TimelineTrack;
		side: "left" | "right";
	}) => void;
	onElementMouseDown: (params: {
		event: React.MouseEvent;
		element: TimelineElementType;
		track: TimelineTrack;
	}) => void;
	onElementClick: (params: {
		event: React.MouseEvent;
		element: TimelineElementType;
		track: TimelineTrack;
	}) => void;
}

interface TimelineElementProps extends ClipHandlers {
	/** The clip as saved: what clicks and drags act on. */
	element: TimelineElementType;
	/** The clip as it looks now, with a change still being made on it. */
	displayElement: TimelineElementType;
	track: TimelineTrack;
	mediaAsset: MediaAsset | null;
	zoomLevel: number;
	isSelected: boolean;
	/** Where a clip being dragged is right now; null when it isn't. */
	draggedStart: MediaTime | null;
	dragOffsetY: number;
	isDropTarget: boolean;
}

/**
 * One clip. It holds no subscriptions of its own: everything it needs comes in
 * as props, so a clip only renders again when it is the one that changed.
 */
export const TimelineElement = memo(function TimelineElement(props: TimelineElementProps) {
	const hasKeyframes = useMemo(
		() => getElementKeyframes({ animations: props.element.animations }).length > 0,
		[props.element.animations],
	);
	return hasKeyframes ? <KeyframedClip {...props} /> : <Clip {...props} />;
});

function getClipPlace({
	displayElement,
	draggedStart,
	zoomLevel,
}: Pick<TimelineElementProps, "displayElement" | "draggedStart" | "zoomLevel">): ClipPlace {
	return {
		left: timelineTimeToSnappedPixels({ time: draggedStart ?? displayElement.startTime, zoomLevel }),
		width: timelineTimeToPixels({ time: displayElement.duration, zoomLevel }),
		pixelsPerSecond: getTimelinePixelsPerSecond({ zoomLevel }),
	};
}

function Clip({
	element,
	displayElement,
	track,
	mediaAsset,
	zoomLevel,
	isSelected,
	draggedStart,
	dragOffsetY,
	isDropTarget,
	onResizeStart,
	onElementMouseDown,
	onElementClick,
	keyframeMarks,
	expandedLanes,
	expansionHeight = 0,
}: TimelineElementProps & {
	keyframeMarks?: ReactNode;
	expandedLanes?: ReactNode;
	expansionHeight?: number;
}) {
	const place = getClipPlace({ displayElement, draggedStart, zoomLevel });
	const baseTrackHeight = getTrackHeight({ type: track.type });

	return (
		<div
			className="absolute top-0 select-none"
			data-element-id={element.id}
			style={{
				left: `${place.left}px`,
				width: `${place.width}px`,
				height: expansionHeight > 0 ? `${baseTrackHeight + expansionHeight}px` : "100%",
				transform: draggedStart === null ? undefined : `translate3d(0, ${dragOffsetY}px, 0)`,
			}}
		>
			<ElementInner
				element={element}
				displayElement={displayElement}
				track={track}
				isSelected={isSelected}
				isExpanded={expansionHeight > 0}
				baseTrackHeight={baseTrackHeight}
				expandedContent={expandedLanes}
				mediaAsset={mediaAsset}
				place={place}
				onElementClick={onElementClick}
				onElementMouseDown={onElementMouseDown}
				onResizeStart={onResizeStart}
				isDropTarget={isDropTarget}
			/>
			{(["in", "out"] as const).map((edge) => {
				const transition = displayElement[edge === "in" ? "transitionIn" : "transitionOut"];
				if (!transition) return null;
				return (
					<div
						key={edge}
						data-testid={`transition-${edge}`}
						className={cn("transition-mark", edge === "out" && "is-out")}
						style={{
							height: `${baseTrackHeight}px`,
							width: `${Math.min(1, transition.duration / displayElement.duration) * 100}%`,
						}}
					/>
				);
			})}
			{isSelected && keyframeMarks && (
				<div
					className="pointer-events-none absolute inset-x-0 top-0 overflow-hidden"
					style={{ height: `${baseTrackHeight}px` }}
				>
					{keyframeMarks}
				</div>
			)}
		</div>
	);
}

/** A clip with keyframes, which adds the diamonds and their lanes. */
function KeyframedClip(props: TimelineElementProps) {
	const { element, displayElement, track, zoomLevel, isSelected, draggedStart } = props;
	const displayedStartTime = draggedStart ?? displayElement.startTime;
	const { left, width } = getClipPlace(props);
	const keyframes = useMemo(
		() => getElementKeyframes({ animations: element.animations }),
		[element.animations],
	);
	const { keyframeDragState, handleKeyframeMouseDown, handleKeyframeClick, getVisualOffsetPx } =
		useKeyframeDrag({ zoomLevel, element, displayedStartTime });
	const isExpanded = useTimelineStore((s) => s.expandedElementIds.has(element.id));
	const rows = useMemo(
		() => (isExpanded ? getExpandedRows({ animations: element.animations }) : []),
		[isExpanded, element.animations],
	);
	const {
		containerRef,
		selectionBox,
		isBoxSelecting,
		handleExpandedAreaMouseDown,
		handleExpandedAreaClick,
	} = useKeyframeBoxSelect({
		trackId: track.id,
		elementId: element.id,
		rows,
		keyframes,
		displayedStartTime,
		zoomLevel,
		elementLeft: left,
	});

	return (
		<Clip
			{...props}
			expansionHeight={rows.length > 0 ? getExpansionHeight({ rows }) : 0}
			keyframeMarks={
				isSelected && (
					<KeyframeIndicators
						indicators={getKeyframeIndicators({
							keyframes,
							trackId: track.id,
							elementId: element.id,
							displayedStartTime,
							zoomLevel,
							elementLeft: left,
							elementWidth: width,
						})}
						dragState={keyframeDragState}
						displayedStartTime={displayedStartTime}
						elementLeft={left}
						onKeyframeMouseDown={handleKeyframeMouseDown}
						onKeyframeClick={handleKeyframeClick}
						getVisualOffsetPx={getVisualOffsetPx}
					/>
				)
			}
			expandedLanes={
				rows.length > 0 && (
					<ExpandedKeyframeLanes
						rows={rows}
						keyframes={keyframes}
						trackId={track.id}
						elementId={element.id}
						displayedStartTime={displayedStartTime}
						zoomLevel={zoomLevel}
						elementLeft={left}
						keyframeDragState={keyframeDragState}
						onKeyframeMouseDown={handleKeyframeMouseDown}
						onKeyframeClick={handleKeyframeClick}
						getVisualOffsetPx={getVisualOffsetPx}
						containerRef={containerRef}
						onLaneMouseDown={handleExpandedAreaMouseDown}
						onLaneClick={handleExpandedAreaClick}
						selectionBox={selectionBox}
						isBoxSelecting={isBoxSelecting}
					/>
				)
			}
		/>
	);
}

function ElementInner({
	element,
	displayElement,
	track,
	isSelected,
	isExpanded,
	baseTrackHeight,
	expandedContent,
	mediaAsset,
	place,
	onElementClick,
	onElementMouseDown,
	onResizeStart,
	isDropTarget = false,
}: {
	element: TimelineElementType;
	displayElement?: TimelineElementType;
	track: TimelineTrack;
	isSelected: boolean;
	isExpanded: boolean;
	baseTrackHeight: number;
	expandedContent: React.ReactNode;
	mediaAsset: MediaAsset | null;
	place: ClipPlace;
	onElementClick: ClipHandlers["onElementClick"];
	onElementMouseDown: ClipHandlers["onElementMouseDown"];
	onResizeStart: ClipHandlers["onResizeStart"];
	isDropTarget?: boolean;
}) {
	const visibleElement = displayElement ?? element;
	const color = labelColor(visibleElement.colorLabel);
	// Pictures fill their clip, so there the colour is a strip along the bottom.
	const hasPicture = track.type === "video";
	const isReducedOpacity =
		(canElementBeHidden(visibleElement) && visibleElement.hidden) ||
		isDropTarget;
	return (
		<div
			className="absolute top-0 bottom-0"
			style={{
				left: `${ELEMENT_RING_WIDTH_PX}px`,
				right: `${ELEMENT_RING_WIDTH_PX}px`,
			}}
		>
			<div
				className="absolute inset-0 rounded-[9px]"
				style={
					isSelected
						? {
								boxShadow: `0 0 0 ${ELEMENT_RING_WIDTH_PX}px var(--ink), 0 0 0 ${ELEMENT_RING_WIDTH_PX + 1}px var(--background)`,
							}
						: undefined
				}
			>
				<div
					className={cn(
						"absolute inset-0 overflow-hidden rounded-[9px]",
						isExpanded && "bg-background",
					)}
				>
					<button
						type="button"
						tabIndex={-1}
						className={cn(
							"absolute inset-0 size-full flex flex-col",
							hasFootage(element)
								? "[[data-trim]_&]:[cursor:var(--trim-cursor)]"
								: "[[data-trim=slide]_&]:[cursor:var(--trim-cursor)]",
						)}
						onClick={(event) => onElementClick({ event, element, track })}
						onMouseDown={(event) => onElementMouseDown({ event, element, track })}
						onDoubleClick={mediaAsset?.nested ? () => invokeAction("open-compound") : undefined}
					>
						<div
							className={cn(
								"flex shrink-0 items-center overflow-hidden",
								getTimelineElementClassName({
									type: getTrackTypeForElementType({
										elementType: element.type,
									}),
								}),
								isReducedOpacity && "opacity-50",
							)}
							style={{ height: `${baseTrackHeight}px`, background: hasPicture ? undefined : color }}
						>
							<div className="flex flex-1 min-h-0 h-full items-center overflow-hidden">
								<ClipContent element={visibleElement} track={track} mediaAsset={mediaAsset} place={place} />
							</div>
						</div>
						{hasPicture && color && (
							<span
								className="pointer-events-none absolute inset-x-0"
								style={{ top: `${baseTrackHeight - LABEL_STRIP_PX}px`, height: `${LABEL_STRIP_PX}px`, backgroundColor: color }}
							/>
						)}
						{expandedContent}
					</button>
				</div>
			</div>

			{isSelected && (
				<>
					<ResizeHandle
						side="left"
						element={element}
						track={track}
						onResizeStart={onResizeStart}
					/>
					<ResizeHandle
						side="right"
						element={element}
						track={track}
						onResizeStart={onResizeStart}
					/>
				</>
			)}
		</div>
	);
}

function ResizeHandle({
	side,
	element,
	track,
	onResizeStart,
}: {
	side: "left" | "right";
	element: TimelineElementType;
	track: TimelineTrack;
	onResizeStart: ClipHandlers["onResizeStart"];
}) {
	const isLeft = side === "left";
	return (
		<button
			type="button"
			className={cn(
				"absolute top-0 bottom-0 w-2",
				isLeft ? "-left-1 cursor-w-resize" : "-right-1 cursor-e-resize",
				// With Alt, an edge that touches another clip moves the cut between them.
				"[[data-trim]_&]:data-on-cut:cursor-col-resize",
			)}
			onMouseEnter={({ currentTarget }) => {
				currentTarget.toggleAttribute("data-on-cut", touchingAt({ track, element, side }) !== null);
			}}
			onMouseDown={(event) => onResizeStart({ event, element, track, side })}
			onClick={(event) => event.stopPropagation()}
			aria-label={`${isLeft ? "Left" : "Right"} resize handle`}
		></button>
	);
}

function KeyframeIndicators({
	indicators,
	dragState,
	displayedStartTime,
	elementLeft,
	onKeyframeMouseDown,
	onKeyframeClick,
	getVisualOffsetPx,
}: {
	indicators: KeyframeIndicator[];
	dragState: KeyframeDragState;
	displayedStartTime: MediaTime;
	elementLeft: number;
	onKeyframeMouseDown: (params: {
		event: React.MouseEvent;
		keyframes: SelectedKeyframeRef[];
	}) => void;
	onKeyframeClick: (params: {
		event: React.MouseEvent;
		keyframes: SelectedKeyframeRef[];
		orderedKeyframes: SelectedKeyframeRef[];
		indicatorTime: MediaTime;
	}) => void;
	getVisualOffsetPx: (params: {
		indicatorTime: MediaTime;
		indicatorOffsetPx: number;
		isBeingDragged: boolean;
		displayedStartTime: MediaTime;
		elementLeft: number;
	}) => number;
}) {
	const { isKeyframeSelected } = useKeyframeSelection();
	const orderedKeyframes = indicators.flatMap(
		(indicator) => indicator.keyframes,
	);

	return indicators.map((indicator) => {
		const isIndicatorSelected = indicator.keyframes.some((keyframe) =>
			isKeyframeSelected({ keyframe }),
		);
		const isBeingDragged = indicator.keyframes.some((keyframe) =>
			dragState.draggingKeyframeIds.has(keyframe.keyframeId),
		);
		const visualOffsetPx = getVisualOffsetPx({
			indicatorTime: indicator.time,
			indicatorOffsetPx: indicator.offsetPx,
			isBeingDragged,
			displayedStartTime,
			elementLeft,
		});

		return (
			<button
				key={indicator.time}
				type="button"
				className="pointer-events-auto absolute top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-grab mr-0.5"
				style={{ left: visualOffsetPx }}
				onMouseDown={(event) =>
					onKeyframeMouseDown({ event, keyframes: indicator.keyframes })
				}
				onClick={(event) =>
					onKeyframeClick({
						event,
						keyframes: indicator.keyframes,
						orderedKeyframes,
						indicatorTime: indicator.time,
					})
				}
				aria-label="Select keyframe"
			>
				<HugeiconsIcon
					icon={KeyframeIcon}
					className={cn(
						"size-3.5 text-black",
						isIndicatorSelected ? "fill-primary" : "fill-white",
					)}
					strokeWidth={1.5}
				/>
			</button>
		);
	});
}

function ExpandedKeyframeLanes({
	rows,
	keyframes,
	trackId,
	elementId,
	displayedStartTime,
	zoomLevel,
	elementLeft,
	keyframeDragState,
	onKeyframeMouseDown,
	onKeyframeClick,
	getVisualOffsetPx,
	containerRef,
	onLaneMouseDown,
	onLaneClick,
	selectionBox,
	isBoxSelecting,
}: {
	rows: ExpandedRow[];
	keyframes: ElementKeyframe[];
	trackId: string;
	elementId: string;
	displayedStartTime: MediaTime;
	zoomLevel: number;
	elementLeft: number;
	keyframeDragState: KeyframeDragState;
	onKeyframeMouseDown: (params: {
		event: React.MouseEvent;
		keyframes: SelectedKeyframeRef[];
	}) => void;
	containerRef: React.RefObject<HTMLDivElement | null>;
	onLaneMouseDown: (event: React.MouseEvent) => void;
	onLaneClick: (event: React.MouseEvent) => void;
	selectionBox: {
		bounds: SelectionBoxBounds;
	} | null;
	isBoxSelecting: boolean;
	onKeyframeClick: (params: {
		event: React.MouseEvent;
		keyframes: SelectedKeyframeRef[];
		orderedKeyframes: SelectedKeyframeRef[];
		indicatorTime: MediaTime;
	}) => void;
	getVisualOffsetPx: (params: {
		indicatorTime: MediaTime;
		indicatorOffsetPx: number;
		isBeingDragged: boolean;
		displayedStartTime: MediaTime;
		elementLeft: number;
	}) => number;
}) {
	const { isKeyframeSelected } = useKeyframeSelection();

	const orderedKeyframes = useMemo(
		() =>
			[...keyframes]
				.sort(
					(a, b) =>
						a.time - b.time || a.propertyPath.localeCompare(b.propertyPath),
				)
				.map((kf) => ({
					trackId,
					elementId,
					propertyPath: kf.propertyPath,
					keyframeId: kf.id,
				})),
		[keyframes, trackId, elementId],
	);

	return (
		// eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- spatial gesture surface (keyframe lanes); keyboard control over keyframes is via global timeline shortcuts, not per-element focus.
		<div
			ref={containerRef}
			className="relative flex flex-col"
			onMouseDown={onLaneMouseDown}
			onClick={onLaneClick}
		>
			{rows.map((row) => {
				const laneKeyframes = keyframes.filter(
					(kf) => kf.propertyPath === row.propertyPath,
				);
				return (
					<div
						key={row.propertyPath}
						className={cn("relative flex items-center bg-muted/50")}
						style={{ height: `${KEYFRAME_LANE_HEIGHT_PX}px` }}
					>
						{laneKeyframes.map((kf) => {
							const keyframeRef: SelectedKeyframeRef = {
								trackId,
								elementId,
								propertyPath: row.propertyPath,
								keyframeId: kf.id,
							};
							const isBeingDragged = keyframeDragState.draggingKeyframeIds.has(
								kf.id,
							);
							const kfLeft = timelineTimeToSnappedPixels({
								time: displayedStartTime + kf.time,
								zoomLevel,
							});
							const offsetPx = kfLeft - elementLeft;
							const visualOffset = getVisualOffsetPx({
								indicatorTime: kf.time,
								indicatorOffsetPx: offsetPx,
								isBeingDragged,
								displayedStartTime,
								elementLeft,
							});
							const isSelected = isKeyframeSelected({
								keyframe: keyframeRef,
							});

							return (
								<button
									key={kf.id}
									type="button"
									className={cn(
										"pointer-events-auto absolute top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-grab",
										isBoxSelecting && "pointer-events-none",
									)}
									style={{ left: visualOffset }}
									onMouseDown={(event) => {
										event.stopPropagation();
										onKeyframeMouseDown({
											event,
											keyframes: [keyframeRef],
										});
									}}
									onClick={(event) => {
										event.stopPropagation();
										onKeyframeClick({
											event,
											keyframes: [keyframeRef],
											orderedKeyframes,
											indicatorTime: kf.time,
										});
									}}
									aria-label="Select keyframe"
								>
									<HugeiconsIcon
										icon={KeyframeIcon}
										className={cn(
											"size-3.5 text-black mr-1",
											isSelected ? "fill-primary" : "fill-white",
										)}
										strokeWidth={1.5}
									/>
								</button>
							);
						})}
					</div>
				);
			})}
			{selectionBox && <SelectionBox bounds={selectionBox.bounds} />}
		</div>
	);
}
