import { createContext, useContext, useSyncExternalStore } from "react";

/** Clips are mounted in steps this wide, so scrolling mostly renders nothing. */
const STEP_PX = 512;
/** How far past the edges clips are ready before they scroll in. */
const MARGIN_PX = 400;

export interface PixelRange {
	from: number;
	to: number;
}

/**
 * Which part of the timeline is on screen, kept outside React. Things that must
 * move with the content (ruler, playhead) listen to every scroll; clips only
 * hear about it when new ones come near.
 */
export class TimelineView {
	left = 0;
	width = 0;
	private range: PixelRange = { from: 0, to: 2048 };
	private scroller: HTMLElement | null = null;
	private readonly scrollListeners = new Set<() => void>();
	private readonly rangeListeners = new Set<() => void>();

	attach(scroller: HTMLElement): () => void {
		this.scroller = scroller;
		scroller.addEventListener("scroll", this.update, { passive: true });
		const observer = new ResizeObserver(this.update);
		observer.observe(scroller);
		this.update();
		return () => {
			scroller.removeEventListener("scroll", this.update);
			observer.disconnect();
			this.scroller = null;
		};
	}

	/** Call right after moving the scroller, so everything lands in one frame. */
	update = (): void => {
		if (!this.scroller) return;
		const { scrollLeft, clientWidth } = this.scroller;
		if (scrollLeft === this.left && clientWidth === this.width) return;
		this.left = scrollLeft;
		this.width = clientWidth;
		for (const listener of this.scrollListeners) listener();

		const next = getMountedRange({ left: scrollLeft, width: clientWidth });
		if (next.from === this.range.from && next.to === this.range.to) return;
		this.range = next;
		for (const listener of this.rangeListeners) listener();
	};

	onScroll = (listener: () => void): (() => void) => {
		this.scrollListeners.add(listener);
		return () => this.scrollListeners.delete(listener);
	};

	onRangeChange = (listener: () => void): (() => void) => {
		this.rangeListeners.add(listener);
		return () => this.rangeListeners.delete(listener);
	};

	getRange = (): PixelRange => this.range;
}

export function getMountedRange({ left, width }: { left: number; width: number }): PixelRange {
	return {
		from: Math.max(0, Math.floor((left - MARGIN_PX) / STEP_PX) * STEP_PX),
		to: Math.ceil((left + width + MARGIN_PX) / STEP_PX) * STEP_PX,
	};
}

/** The part of a clip inside `range`, measured from the clip's own left edge. */
export function getSpanInRange({
	range,
	left,
	width,
}: {
	range: PixelRange;
	left: number;
	width: number;
}): PixelRange | null {
	const from = Math.max(0, range.from - left);
	const to = Math.min(width, range.to - left);
	return to > from ? { from, to } : null;
}

const TimelineViewContext = createContext<TimelineView | null>(null);
export const TimelineViewProvider = TimelineViewContext.Provider;

export function useTimelineView(): TimelineView {
	const view = useContext(TimelineViewContext);
	if (!view) throw new Error("useTimelineView must be used inside the timeline");
	return view;
}

export function useMountedRange(): PixelRange {
	const view = useTimelineView();
	return useSyncExternalStore(view.onRangeChange, view.getRange, view.getRange);
}
