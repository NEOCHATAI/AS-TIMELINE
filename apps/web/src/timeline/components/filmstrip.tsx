"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef } from "react";
import { useEditor } from "@/editor/use-editor";
import { useCommittedRef } from "@/hooks/use-committed-ref";
import { filmstripCache } from "@/services/filmstrip-cache/service";
import type { RetimeConfig } from "@/timeline";
import { filmstripTiles } from "@/timeline/filmstrip-tiles";
import { getSpanInRange, useTimelineView } from "@/timeline/timeline-view";
import type { ClipPlace } from "./clip-content";

/**
 * Real frames along a video clip. Only the part of the clip near the screen is
 * drawn, so a long video zoomed far in costs no more than a short one. Nothing
 * here measures the page: with many clips that alone could fill a frame.
 */
export function Filmstrip(props: {
	mediaId: string;
	file: File;
	tileWidth: number;
	height: number;
	place: ClipPlace;
	sourceStartSec: number;
	sourceDurationSec: number;
	retime?: RetimeConfig;
}) {
	const editor = useEditor();
	const view = useTimelineView();
	const consumerId = useId();
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const frameRequestRef = useRef<number | null>(null);
	const drawnSpanRef = useRef({ from: -1, to: -1 });
	const propsRef = useCommittedRef(props);

	const draw = useCallback(
		function redraw() {
			const canvas = canvasRef.current;
			const context = canvas?.getContext("2d");
			if (!canvas || !context) return;

			const { mediaId, file, tileWidth, height, place, sourceStartSec, sourceDurationSec, retime } =
				propsRef.current;
			const span = getSpanInRange({ range: view.getRange(), ...place });
			if (!span || height <= 0) return;
			const { from, to } = span;
			drawnSpanRef.current = span;

			const tiles = filmstripTiles({
				fromPx: from,
				toPx: to,
				clipWidthPx: place.width,
				tileWidthPx: tileWidth,
				pixelsPerSecond: place.pixelsPerSecond,
				sourceStartSec,
				sourceDurationSec,
				retime,
			});

			const scale = window.devicePixelRatio || 1;
			const frameHeight = Math.round(height * scale);
			const canvasWidth = Math.max(1, Math.ceil((to - from) * scale));
			// Resizing throws the picture away, so only when it really changed.
			if (canvas.width !== canvasWidth) canvas.width = canvasWidth;
			if (canvas.height !== frameHeight) canvas.height = frameHeight;
			context.clearRect(0, 0, canvasWidth, frameHeight);
			canvas.style.left = `${from}px`;
			canvas.style.width = `${to - from}px`;

			for (const { x, timeMs } of tiles) {
				const key = { mediaId, height: frameHeight, timeMs };
				const frame = filmstripCache.get(key) ?? filmstripCache.nearest(key);
				if (!frame) continue;
				context.drawImage(frame, (x - from) * scale, 0, tileWidth * scale + 1, frameHeight);
			}

			filmstripCache.want({
				consumerId,
				request: {
					mediaId,
					file,
					height: frameHeight,
					timesMs: tiles.map((tile) => tile.timeMs),
					isBusy: () => editor.playback.getIsPlaying(),
				},
				onFrame: () => {
					if (frameRequestRef.current !== null) return;
					frameRequestRef.current = requestAnimationFrame(() => {
						frameRequestRef.current = null;
						redraw();
					});
				},
			});
		},
		[consumerId, editor.playback, propsRef, view],
	);

	// Zoom, trim and moves all re-render the clip.
	useLayoutEffect(() => {
		draw();
	});

	useEffect(() => {
		const stopListening = view.onRangeChange(() => {
			const span = getSpanInRange({ range: view.getRange(), ...propsRef.current.place });
			const drawn = drawnSpanRef.current;
			if (span && (span.from !== drawn.from || span.to !== drawn.to)) draw();
		});
		return () => {
			stopListening();
			if (frameRequestRef.current !== null) cancelAnimationFrame(frameRequestRef.current);
			frameRequestRef.current = null;
			filmstripCache.forget({ consumerId });
		};
	}, [consumerId, draw, propsRef, view]);

	return (
		<div className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="filmstrip">
			<canvas ref={canvasRef} className="absolute top-0 h-full" />
		</div>
	);
}
