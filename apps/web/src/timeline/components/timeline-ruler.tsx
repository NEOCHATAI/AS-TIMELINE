import { useCallback, useLayoutEffect, useRef } from "react";
import { DEFAULT_FPS } from "@/fps/defaults";
import { useEditor } from "@/editor/use-editor";
import { useCommittedRef } from "@/hooks/use-committed-ref";
import { MarkedRange } from "@/range/components/marked-range";
import { getTimelinePixelsPerSecond } from "@/timeline/pixel-utils";
import { formatRulerLabel, getRulerConfig, shouldShowLabel } from "@/timeline/ruler-utils";
import { useTimelineView } from "@/timeline/timeline-view";
import { TICKS_PER_SECOND } from "@/wasm";
import { TIMELINE_RULER_HEIGHT_PX } from "./layout";

interface TimelineRulerProps {
	zoomLevel: number;
	dynamicTimelineWidth: number;
	rulerRef: React.Ref<HTMLDivElement>;
	handleTimelineContentClick: (e: React.MouseEvent) => void;
	handleRulerTrackingMouseDown: (e: React.MouseEvent) => void;
	handleRulerMouseDown: (e: React.MouseEvent) => void;
}

export function TimelineRuler({
	zoomLevel,
	dynamicTimelineWidth,
	rulerRef,
	handleTimelineContentClick,
	handleRulerTrackingMouseDown,
	handleRulerMouseDown,
}: TimelineRulerProps) {
	const durationTicks = useEditor((e) => e.timeline.getTotalDuration());
	const visibleSeconds = dynamicTimelineWidth / getTimelinePixelsPerSecond({ zoomLevel });

	return (
		<div
			role="slider"
			tabIndex={0}
			aria-label="Timeline ruler"
			aria-valuemin={0}
			aria-valuemax={Math.max(durationTicks / TICKS_PER_SECOND, visibleSeconds)}
			aria-valuenow={0}
			className="relative flex-1 overflow-x-visible"
			style={{ height: TIMELINE_RULER_HEIGHT_PX }}
			onClick={(event) => {
				// Ruler seek already happens on mousedown via playhead scrubbing.
				// Forwarding the follow-up click re-enters the selection-clearing path.
				if (event.target === event.currentTarget) {
					handleTimelineContentClick(event);
				}
			}}
			onMouseDown={handleRulerTrackingMouseDown}
			onKeyDown={() => {}}
		>
			<div
				role="none"
				ref={rulerRef}
				className="relative cursor-default select-none"
				style={{
					height: TIMELINE_RULER_HEIGHT_PX,
					width: `${dynamicTimelineWidth}px`,
				}}
				onMouseDown={handleRulerMouseDown}
			>
				<RulerMarks zoomLevel={zoomLevel} />
				<MarkedRange zoomLevel={zoomLevel} />
			</div>
		</div>
	);
}

const LABEL_FONT_PX = 10;
/** Clear of the mark, and of the playhead when it rests on one. */
const LABEL_GAP_PX = 7;
/** Marks fade in as they get room, instead of popping. */
const TICK_FADE = { from: 16, to: 34 };

/** The marks on screen, drawn as one picture that stays put while content scrolls. */
function RulerMarks({ zoomLevel }: { zoomLevel: number }) {
	const view = useTimelineView();
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const inkRef = useRef<{ color: string; font: string } | null>(null);
	const fps = useEditor((e) => e.project.getActiveOrNull()?.settings.fps) ?? DEFAULT_FPS;
	const propsRef = useCommittedRef({ zoomLevel, fps });

	const draw = useCallback(() => {
		const canvas = canvasRef.current;
		const context = canvas?.getContext("2d");
		if (!canvas || !context || view.width <= 0) return;

		if (!inkRef.current) {
			const style = getComputedStyle(canvas);
			inkRef.current = { color: style.color, font: style.fontFamily };
		}
		const { color, font } = inkRef.current;
		const { zoomLevel: zoom, fps: frameRate } = propsRef.current;
		const scale = window.devicePixelRatio || 1;
		const width = Math.ceil(view.width * scale);
		const height = Math.round(TIMELINE_RULER_HEIGHT_PX * scale);
		if (canvas.width !== width || canvas.height !== height) {
			canvas.width = width;
			canvas.height = height;
			canvas.style.width = `${view.width}px`;
			canvas.style.height = `${TIMELINE_RULER_HEIGHT_PX}px`;
		}

		context.setTransform(1, 0, 0, 1, 0, 0);
		context.clearRect(0, 0, width, height);
		context.setTransform(scale, 0, 0, scale, 0, 0);
		context.fillStyle = color;
		context.font = `${LABEL_FONT_PX}px ${font}`;
		context.textBaseline = "top";

		const pixelsPerSecond = getTimelinePixelsPerSecond({ zoomLevel: zoom });
		const { labelIntervalSeconds, tickIntervalSeconds } = getRulerConfig({ zoomLevel: zoom, fps: frameRate });
		const spacing = tickIntervalSeconds * pixelsPerSecond;
		const fade = Math.max(0, Math.min(1, (spacing - TICK_FADE.from) / (TICK_FADE.to - TICK_FADE.from)));
		// One label's width before the edge, for a label that is half scrolled out.
		const first = Math.max(0, Math.floor((view.left - 60) / spacing));
		const last = Math.ceil((view.left + view.width) / spacing);

		for (let index = first; index <= last; index++) {
			const seconds = index * tickIntervalSeconds;
			const x = Math.round((seconds * pixelsPerSecond - view.left) * scale) / scale;
			if (shouldShowLabel({ time: seconds, labelIntervalSeconds })) {
				context.globalAlpha = 0.45;
				context.fillRect(x, 4, 1, 10);
				context.globalAlpha = 0.85;
				context.fillText(formatRulerLabel({ timeInSeconds: seconds, fps: frameRate }), x + LABEL_GAP_PX, 4);
			} else {
				context.globalAlpha = 0.12 + 0.2 * fade;
				context.fillRect(x, 6, 1, 6);
			}
		}
	}, [propsRef, view]);

	// Watches the page itself: React hears of a new theme before its colours are there.
	useLayoutEffect(() => {
		const observer = new MutationObserver(() => {
			inkRef.current = null;
			draw();
		});
		observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
		return () => observer.disconnect();
	}, [draw]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: a zoom or frame rate change needs a new drawing
	useLayoutEffect(draw, [draw, zoomLevel, fps]);
	// Before the timeline measures itself, or the first width goes unheard and nothing is drawn.
	useLayoutEffect(() => view.onScroll(draw), [draw, view]);

	return (
		<canvas ref={canvasRef} className="text-muted-foreground pointer-events-none sticky left-0 block" aria-hidden />
	);
}
