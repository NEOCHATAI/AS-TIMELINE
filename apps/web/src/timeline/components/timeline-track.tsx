"use client";

import { memo } from "react";
import type { MediaAsset } from "@/media/types";
import {
	type ElementDragView,
	hasMediaId,
	type TimelineElement as TimelineElementType,
	type TimelineTrack,
	timelineTimeToPixels,
} from "@/timeline";
import { type PixelRange, useMountedRange } from "@/timeline/timeline-view";
import { addMediaTime } from "@/wasm";
import { TIMELINE_LAYERS } from "./layers";
import { type ClipHandlers, TimelineElement } from "./timeline-element";

interface TimelineTrackContentProps extends ClipHandlers {
	track: TimelineTrack;
	/** The same track with changes still being made on it, if there are any. */
	previewTrack: TimelineTrack | null;
	mediaById: ReadonlyMap<string, MediaAsset>;
	selectedIds: ReadonlySet<string>;
	zoomLevel: number;
	/** Only given to tracks that hold a clip being dragged. */
	dragView: Extract<ElementDragView, { kind: "dragging" }> | null;
	onTrackMouseDown: (event: React.MouseEvent) => void;
	onTrackMouseUp: (event: React.MouseEvent) => void;
	shouldIgnoreClick: () => boolean;
	targetElementId: string | null;
}

export const TimelineTrackContent = memo(function TimelineTrackContent({
	track,
	previewTrack,
	mediaById,
	selectedIds,
	zoomLevel,
	dragView,
	onResizeStart,
	onElementMouseDown,
	onElementClick,
	onTrackMouseDown,
	onTrackMouseUp,
	shouldIgnoreClick,
	targetElementId,
}: TimelineTrackContentProps) {
	const range = useMountedRange();
	const previewById = previewTrack
		? new Map(previewTrack.elements.map((element) => [element.id, element as TimelineElementType]))
		: null;

	return (
		<div className="relative size-full">
			<button
				type="button"
				className="absolute inset-0 m-0 size-full appearance-none border-0 bg-transparent p-0"
				aria-label={`Select ${track.name} track`}
				onMouseUp={(event) => {
					if (shouldIgnoreClick()) return;
					onTrackMouseUp(event);
				}}
				onMouseDown={(event) => {
					event.preventDefault();
					onTrackMouseDown(event);
				}}
			/>
			{/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- spatial gesture surface; the wrapping <button> handles keyboard track selection, this <div> only forwards background clicks for box-select / deselect. */}
			<div
				className="relative h-full min-w-full"
				style={{ zIndex: TIMELINE_LAYERS.trackContent }}
				onMouseUp={(event) => {
					if (event.target !== event.currentTarget) return;
					if (shouldIgnoreClick()) return;
					onTrackMouseUp(event);
				}}
				onMouseDown={(event) => {
					if (event.target !== event.currentTarget) return;
					event.preventDefault();
					onTrackMouseDown(event);
				}}
			>
				{track.elements.length === 0 && (
					<div className="text-muted-foreground border-muted/30 pointer-events-none flex size-full items-center justify-center rounded-sm border-2 border-dashed text-xs" />
				)}
				{track.elements.map((element: TimelineElementType) => {
					const displayElement = previewById?.get(element.id) ?? element;
					const dragOffset = dragView?.memberTimeOffsets.get(element.id);
					// A clip in the hand stays, wherever the timeline scrolls to.
					if (dragOffset === undefined && !isInRange({ element: displayElement, zoomLevel, range })) {
						return null;
					}
					return (
						<TimelineElement
							key={element.id}
							element={element}
							displayElement={displayElement}
							track={track}
							mediaAsset={hasMediaId(element) ? (mediaById.get(element.mediaId) ?? null) : null}
							zoomLevel={zoomLevel}
							isSelected={selectedIds.has(element.id)}
							draggedStart={
								dragView && dragOffset !== undefined
									? addMediaTime({ a: dragView.currentTime, b: dragOffset })
									: null
							}
							dragOffsetY={
								dragView && dragOffset !== undefined && !dragView.onOwnTrackIds?.has(element.id)
									? dragView.currentMouseY - dragView.startMouseY
									: 0
							}
							isDropTarget={element.id === targetElementId}
							onResizeStart={onResizeStart}
							onElementMouseDown={onElementMouseDown}
							onElementClick={onElementClick}
						/>
					);
				})}
			</div>
		</div>
	);
});

function isInRange({
	element,
	zoomLevel,
	range,
}: {
	element: TimelineElementType;
	zoomLevel: number;
	range: PixelRange;
}): boolean {
	const left = timelineTimeToPixels({ time: element.startTime, zoomLevel });
	const right = left + timelineTimeToPixels({ time: element.duration, zoomLevel });
	return right >= range.from && left <= range.to;
}
