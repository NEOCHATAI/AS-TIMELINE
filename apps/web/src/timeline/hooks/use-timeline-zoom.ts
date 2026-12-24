import { type RefObject, useEffect, useLayoutEffect, useReducer, useState } from "react";
import { flushSync } from "react-dom";
import { useEditor } from "@/editor/use-editor";
import { useCommittedRef } from "@/hooks/use-committed-ref";
import { ZoomController, type ZoomConfig } from "@/timeline/controllers/zoom-controller";
import type { TimelineView } from "@/timeline/timeline-view";
import type { MediaTime } from "@/wasm";

interface UseTimelineZoomProps {
	view: TimelineView;
	containerRef: RefObject<HTMLDivElement | null>;
	minZoom: number;
	initialZoom?: number;
	initialScrollLeft?: number;
	initialPlayheadTime?: MediaTime;
	tracksScrollRef: RefObject<HTMLDivElement | null>;
	rulerScrollRef: RefObject<HTMLDivElement | null>;
}

export function useTimelineZoom({
	view,
	containerRef,
	minZoom,
	initialZoom,
	initialScrollLeft,
	initialPlayheadTime,
	tracksScrollRef,
	rulerScrollRef,
}: UseTimelineZoomProps) {
	const editor = useEditor();
	const config: ZoomConfig = {
		minZoom,
		getContainerEl: () => containerRef.current,
		getTracksScrollEl: () => tracksScrollRef.current,
		getRulerScrollEl: () => rulerScrollRef.current,
		getCurrentPlayheadTime: () => editor.playback.getCurrentTime(),
		seek: (time) => editor.playback.seek({ time }),
		setTimelineViewState: (viewState) => editor.project.setTimelineViewState({ viewState }),
	};
	const configRef = useCommittedRef(config);
	const [controller] = useState(() => new ZoomController({ configRef, initialZoom }));
	const zoomLevel = controller.zoomLevel;

	const [, rerender] = useReducer((n: number) => n + 1, 0);
	useEffect(
		() =>
			controller.subscribe((isFrame) => {
				// Drawn in the frame that computed it, or the zoom trails the hand by one.
				if (isFrame) flushSync(rerender);
				else rerender();
			}),
		[controller],
	);

	useEffect(() => {
		controller.reconcileInitialAndMinZoom({ minZoom, initialZoom });
	}, [controller, minZoom, initialZoom]);

	useLayoutEffect(() => {
		controller.applyZoomLayout(zoomLevel);
		view.update();
	}, [controller, view, zoomLevel]);

	useEffect(() => {
		return controller.restoreInitialScrollIfNeeded(initialScrollLeft);
	}, [controller, initialScrollLeft]);

	useEffect(() => {
		controller.restoreInitialPlayheadIfNeeded(initialPlayheadTime);
	}, [controller, initialPlayheadTime]);

	useEffect(() => () => controller.destroy(), [controller]);

	return {
		zoomLevel,
		setZoomLevel: controller.setZoomLevel,
		glideTo: controller.glideTo,
		saveScrollPosition: controller.saveScrollPosition,
	};
}
