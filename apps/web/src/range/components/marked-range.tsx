import { formatTimecode } from "opencut-wasm";
import { type KeyboardEvent, type MouseEvent as ReactMouseEvent, useEffect, useRef, useState } from "react";
import { registerCanceller } from "@/editor/cancel-interaction";
import { useEditor } from "@/editor/use-editor";
import { useShiftKey } from "@/hooks/use-shift-key";
import { frameLength } from "@/playback/clock";
import { getBookmarkSnapPoints } from "@/timeline/bookmarks/snap-source";
import { getMouseTimeFromClientX } from "@/timeline/drag-utils";
import { getElementEdgeSnapPoints } from "@/timeline/element-snap-source";
import { timelineTimeToSnappedPixels } from "@/timeline/pixel-utils";
import { getPlayheadSnapPoints } from "@/timeline/playhead-snap-source";
import { buildTimelineSnapPoints, getTimelineSnapThresholdInTicks, resolveTimelineSnap } from "@/timeline/snapping";
import { useTimelineStore } from "@/timeline/timeline-store";
import { cn } from "@/utils/ui";
import { type MediaTime, roundFrameTime, roundMediaTime, subMediaTime, TICKS_PER_SECOND } from "@/wasm";
import { markRange } from "../actions";
import { dragEnd, markedRange, type TimeRange } from "../marks";
import { getMarks } from "../read";

type Side = "in" | "out";

const LABELS = { in: "Start of the marked part", out: "End of the marked part" };

/** The marked part on the ruler, with an end on each side to drag. */
export function MarkedRange({ zoomLevel }: { zoomLevel: number }) {
	const marks = useEditor((e) => getMarks({ editor: e }));
	const duration = useEditor((e) => e.timeline.getTotalDuration());
	const saved = markedRange({ marks, duration });
	const rootRef = useRef<HTMLDivElement>(null);
	const { dragged, startDrag, step } = useDragEnd({ rootRef, saved, duration, zoomLevel });

	const range = dragged ?? saved;
	const left = range ? timelineTimeToSnappedPixels({ time: range.start, zoomLevel }) : 0;
	const right = range ? timelineTimeToSnappedPixels({ time: range.end, zoomLevel }) : 0;

	return (
		<div ref={rootRef} className="pointer-events-none absolute inset-0">
			{range && (
				<div
					className="bg-primary/25 border-primary absolute inset-y-0 border-x-2"
					style={{ left, width: Math.max(2, right - left) }}
				>
					{(["in", "out"] as const).map((side) => (
						<RangeEnd
							key={side}
							side={side}
							range={range}
							duration={duration}
							onMouseDown={(event) => startDrag({ event, side })}
							onStep={(frames) => step({ side, frames })}
						/>
					))}
				</div>
			)}
		</div>
	);
}

function RangeEnd({
	side,
	range,
	duration,
	onMouseDown,
	onStep,
}: {
	side: Side;
	range: TimeRange;
	duration: MediaTime;
	onMouseDown: (event: ReactMouseEvent) => void;
	onStep: (frames: number) => void;
}) {
	const fps = useEditor((e) => e.project.getActive().settings.fps);
	const time = side === "in" ? range.start : range.end;
	const timecode = formatTimecode({ time, format: "HH:MM:SS:FF", rate: fps }) ?? "";

	const handleKeyDown = (event: KeyboardEvent) => {
		if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
		event.preventDefault();
		event.stopPropagation();
		onStep((event.key === "ArrowRight" ? 1 : -1) * (event.shiftKey ? 10 : 1));
	};

	return (
		<div
			role="slider"
			tabIndex={0}
			aria-label={LABELS[side]}
			aria-valuemin={0}
			aria-valuemax={duration / TICKS_PER_SECOND}
			aria-valuenow={time / TICKS_PER_SECOND}
			aria-valuetext={timecode}
			title={`${LABELS[side]}, ${timecode}`}
			className={cn(
				"pointer-events-auto absolute inset-y-0 w-2.5 cursor-ew-resize focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
				side === "in" ? "-left-1.5" : "-right-1.5",
			)}
			onMouseDown={onMouseDown}
			onClick={(event) => event.stopPropagation()}
			onKeyDown={handleKeyDown}
		>
			<span
				className={cn("bg-primary absolute top-0 h-2 w-1.5", side === "in" ? "left-1.5 rounded-br" : "right-1.5 rounded-bl")}
				aria-hidden="true"
			/>
		</div>
	);
}

function useDragEnd({
	rootRef,
	saved,
	duration,
	zoomLevel,
}: {
	rootRef: React.RefObject<HTMLDivElement | null>;
	saved: TimeRange | null;
	duration: MediaTime;
	zoomLevel: number;
}) {
	const editor = useEditor();
	const isShiftHeldRef = useShiftKey();
	const [dragged, setDragged] = useState<TimeRange | null>(null);
	const stopRef = useRef<(() => void) | null>(null);
	useEffect(() => () => stopRef.current?.(), []);

	const frame = () => frameLength(editor.project.getActive().settings.fps);

	const snap = (time: MediaTime): MediaTime => {
		const { fps } = editor.project.getActive().settings;
		const onFrame = roundFrameTime({ time, fps });
		if (!useTimelineStore.getState().snappingEnabled || isShiftHeldRef.current) return onFrame;
		const { tracks, bookmarks } = editor.scenes.getActiveScene();
		const { snapPoint, snappedTime } = resolveTimelineSnap({
			targetTime: time,
			snapPoints: buildTimelineSnapPoints({
				sources: [
					() => getElementEdgeSnapPoints({ tracks }),
					() => getPlayheadSnapPoints({ playheadTime: editor.playback.getCurrentTime() }),
					() => getBookmarkSnapPoints({ bookmarks }),
				],
			}),
			maxSnapDistance: getTimelineSnapThresholdInTicks({ zoomLevel }),
		});
		return snapPoint ? snappedTime : onFrame;
	};

	const startDrag = ({ event, side }: { event: ReactMouseEvent; side: Side }) => {
		if (event.button !== 0 || !saved) return;
		// The ruler below would move the playhead here.
		event.preventDefault();
		event.stopPropagation();
		stopRef.current?.();
		let current = saved;

		const move = ({ clientX }: MouseEvent) => {
			const root = rootRef.current;
			if (!root) return;
			const time = getMouseTimeFromClientX({
				clientX,
				containerRect: root.getBoundingClientRect(),
				zoomLevel,
				scrollLeft: 0,
			});
			current = dragEnd({ range: saved, side, time: snap(time), duration, frame: frame() });
			setDragged(current);
			// Shows the first or the last frame that will be in the part.
			editor.playback.setPreviewTime({
				time: side === "in" ? current.start : subMediaTime({ a: current.end, b: frame() }),
			});
		};
		const stop = () => {
			window.removeEventListener("mousemove", move);
			window.removeEventListener("mouseup", finish);
			unregister();
			stopRef.current = null;
			setDragged(null);
			editor.playback.setPreviewTime({ time: null });
		};
		const finish = () => {
			stop();
			if (current.start !== saved.start || current.end !== saved.end) markRange({ editor, ...current });
		};
		const unregister = registerCanceller({ fn: stop });
		window.addEventListener("mousemove", move);
		window.addEventListener("mouseup", finish);
		stopRef.current = stop;
	};

	const step = ({ side, frames }: { side: Side; frames: number }) => {
		if (!saved) return;
		const from = side === "in" ? saved.start : saved.end;
		const time = roundMediaTime({ time: from + frames * frame() });
		markRange({ editor, ...dragEnd({ range: saved, side, time, duration, frame: frame() }) });
	};

	return { dragged, startDrag, step };
}
