"use client";

import { type RefObject, useCallback, useEffect, useRef } from "react";
import { useEditor } from "@/editor/use-editor";
import { useCommittedRef } from "@/hooks/use-committed-ref";
import { getCenteredLineLeft, timelineTimeToSnappedPixels } from "@/timeline";
import { getMouseTimeFromClientX } from "@/timeline/drag-utils";
import { useTimelineView } from "@/timeline/timeline-view";
import { snapSeekMediaTime } from "@/wasm";
import { TIMELINE_LAYERS } from "./layers";

const MODIFIER_KEYS = new Set(["Control", "Shift", "Alt", "Meta"]);

/**
 * Passing the mouse over the timeline shows the frame under it in the preview,
 * marked by its own thin line. The red playhead stays put until a click.
 * Everything here is written straight to the DOM so it keeps up with the mouse.
 */
export function TimelineSkimLine({
	areaRef,
	tracksScrollRef,
	zoomLevel,
}: {
	/** The ruler and tracks: where hovering counts. */
	areaRef: RefObject<HTMLDivElement | null>;
	tracksScrollRef: RefObject<HTMLDivElement | null>;
	zoomLevel: number;
}) {
	const editor = useEditor();
	const view = useTimelineView();
	const lineRef = useRef<HTMLDivElement>(null);
	const mouseXRef = useRef<number | null>(null);
	const zoomRef = useCommittedRef(zoomLevel);

	const hide = useCallback(() => {
		editor.playback.setPreviewTime({ time: null });
		if (lineRef.current) lineRef.current.style.display = "none";
	}, [editor]);

	const show = useCallback(() => {
		const clientX = mouseXRef.current;
		const scroller = tracksScrollRef.current;
		const line = lineRef.current;
		if (clientX === null || !scroller || !line) return;

		const fps = editor.project.getActive()?.settings.fps;
		const duration = editor.timeline.getTotalDuration();
		const mouseTime = getMouseTimeFromClientX({
			clientX,
			containerRect: scroller.getBoundingClientRect(),
			zoomLevel: zoomRef.current,
			scrollLeft: scroller.scrollLeft,
		});
		// Past the end there is nothing to look at.
		if (!fps || editor.playback.getIsPlaying() || mouseTime > duration) {
			hide();
			return;
		}

		const time = snapSeekMediaTime({ time: mouseTime, duration, fps });
		editor.playback.setPreviewTime({ time });
		const centerPixel = timelineTimeToSnappedPixels({
			time,
			zoomLevel: zoomRef.current,
		});
		line.style.transform = `translate3d(${getCenteredLineLeft({ centerPixel }) - scroller.scrollLeft}px, 0, 0)`;
		line.style.display = "block";
	}, [editor, hide, tracksScrollRef, zoomRef]);

	const leave = useCallback(() => {
		mouseXRef.current = null;
		hide();
	}, [hide]);

	useEffect(() => {
		const area = areaRef.current;
		const scroller = tracksScrollRef.current;
		if (!area || !scroller) return;

		const onMouseMove = (event: MouseEvent) => {
			// A held button means a drag, which has its own feedback.
			if (event.buttons !== 0) {
				leave();
				return;
			}
			mouseXRef.current = event.clientX;
			show();
		};
		const onMouseDown = (event: MouseEvent) => {
			leave();
			// The scroller itself is only hit on its scrollbar.
			if (event.button !== 0 || event.target === scroller) return;
			// A click places the playhead, so playback must not carry it off.
			if (editor.playback.getIsPlaying()) editor.playback.pause();
		};
		// After a keyboard edit or jump the preview should show the playhead.
		const onKeyDown = (event: KeyboardEvent) => {
			if (!MODIFIER_KEYS.has(event.key)) leave();
		};

		area.addEventListener("mousemove", onMouseMove);
		area.addEventListener("mouseleave", leave);
		area.addEventListener("mousedown", onMouseDown, true);
		const unsubscribeScroll = view.onScroll(show);
		window.addEventListener("keydown", onKeyDown, true);
		const unsubscribeSeek = editor.playback.onSeek(hide);
		const unsubscribePlayback = editor.playback.subscribe(() => {
			if (editor.playback.getIsPlaying()) hide();
		});

		return () => {
			area.removeEventListener("mousemove", onMouseMove);
			area.removeEventListener("mouseleave", leave);
			area.removeEventListener("mousedown", onMouseDown, true);
			unsubscribeScroll();
			window.removeEventListener("keydown", onKeyDown, true);
			unsubscribeSeek();
			unsubscribePlayback();
			leave();
		};
	}, [areaRef, tracksScrollRef, editor, hide, show, leave, view]);

	// Zooming with the wheel moves the time under a resting mouse.
	useEffect(() => {
		show();
	}, [zoomLevel, show]);

	return (
		<div
			ref={lineRef}
			data-testid="skim-line"
			className="skim-line pointer-events-none absolute top-0 bottom-0 left-0"
			style={{ display: "none", zIndex: TIMELINE_LAYERS.skimLine }}
		/>
	);
}
