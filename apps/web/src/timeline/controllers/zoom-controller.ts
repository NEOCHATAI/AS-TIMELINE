import { glideShare } from "@/timeline/controllers/smooth-scroll";
import { getTimelinePixelsPerSecond } from "@/timeline/pixel-utils";
import { TIMELINE_ZOOM_MAX } from "@/timeline/scale";
import { prefersReducedMotion } from "@/utils/browser";
import { type MediaTime, TICKS_PER_SECOND } from "@/wasm";

type ZoomUpdater = number | ((prev: number) => number);

/** A moment that stays at the same spot on screen while zooming. */
interface Anchor {
	seconds: number;
	x: number;
}

export interface ZoomConfig {
	minZoom: number;
	getContainerEl: () => HTMLDivElement | null;
	getTracksScrollEl: () => HTMLDivElement | null;
	getRulerScrollEl: () => HTMLDivElement | null;
	getCurrentPlayheadTime: () => MediaTime;
	seek: (time: MediaTime) => void;
	setTimelineViewState: (viewState: {
		zoomLevel: number;
		scrollLeft: number;
		playheadTime: MediaTime;
	}) => void;
}

export interface ZoomConfigRef {
	readonly current: ZoomConfig;
}

const SAVE_DELAY_MS = 300;
/** Close enough to the target to stop: a fifth of a percent. */
const SETTLED = 0.002;
/** A mouse at rest still jitters by a pixel or two. */
const SAME_SPOT_PX = 3;

function clampZoom({ zoomLevel, minZoom }: { zoomLevel: number; minZoom: number }): number {
	return Math.max(minZoom, Math.min(TIMELINE_ZOOM_MAX, zoomLevel));
}

export class ZoomController {
	private readonly configRef: ZoomConfigRef;
	private readonly subscribers = new Set<(isFrame: boolean) => void>();

	private zoomLevelValue: number;
	/** The zoom the page is laid out for right now. */
	private laidOutZoom: number;
	private targetZoom: number;
	private anchor: Anchor | null = null;
	private frame: number | null = null;
	private lastFrameTime = 0;
	private hasInitialized = false;
	private hasRestoredPlayhead = false;
	private hasRestoredScroll = false;
	private saveTimeout: ReturnType<typeof setTimeout> | null = null;

	constructor(deps: { configRef: ZoomConfigRef; initialZoom?: number }) {
		this.configRef = deps.configRef;

		const minZoom = this.config.minZoom;
		this.zoomLevelValue =
			deps.initialZoom !== undefined
				? clampZoom({ zoomLevel: deps.initialZoom, minZoom })
				: minZoom;
		this.laidOutZoom = this.zoomLevelValue;
		this.targetZoom = this.zoomLevelValue;
		this.hasInitialized = deps.initialZoom !== undefined;

		this.setZoomLevel = this.setZoomLevel.bind(this);
		this.glideTo = this.glideTo.bind(this);
		this.saveScrollPosition = this.saveScrollPosition.bind(this);
	}

	private get config(): ZoomConfig {
		return this.configRef.current;
	}

	get zoomLevel(): number {
		return this.zoomLevelValue;
	}

	/** `isFrame` marks a change made inside an animation frame, to be drawn in it. */
	subscribe(fn: (isFrame: boolean) => void): () => void {
		this.subscribers.add(fn);
		return () => this.subscribers.delete(fn);
	}

	destroy(): void {
		this.stopGlide();
		if (this.saveTimeout) clearTimeout(this.saveTimeout);
		this.saveTimeout = null;
	}

	/** Changes the zoom at once: dragging the slider, limits, loading a project. */
	setZoomLevel(zoomLevelOrUpdater: ZoomUpdater): void {
		this.stopGlide();
		const nextZoom = this.resolve(zoomLevelOrUpdater, this.zoomLevelValue);
		this.targetZoom = nextZoom;
		if (nextZoom === this.zoomLevelValue) return;
		this.anchor = this.findAnchor();
		this.zoomLevelValue = nextZoom;
		this.notify(false);
	}

	/**
	 * Eases to a zoom, keeping one moment still: the one under the mouse when
	 * `clientX` is given, else the playhead, else the middle of the view.
	 */
	glideTo(
		zoomLevelOrUpdater: ZoomUpdater,
		{ clientX, anchor }: { clientX?: number; anchor?: Anchor } = {},
	): void {
		this.targetZoom = this.resolve(zoomLevelOrUpdater, this.targetZoom);
		const next = anchor ?? this.findAnchor(clientX);
		const isSameSpot =
			this.frame !== null && this.anchor && next && Math.abs(this.anchor.x - next.x) <= SAME_SPOT_PX;
		if (!isSameSpot) this.anchor = next;

		if (prefersReducedMotion()) {
			this.zoomLevelValue = this.targetZoom;
			this.notify(false);
			return;
		}
		if (this.frame !== null) return;
		this.lastFrameTime = performance.now();
		this.frame = requestAnimationFrame(this.step);
	}

	private step = (now: number): void => {
		const gap = Math.log(this.targetZoom / this.zoomLevelValue);
		const share = glideShare(now - this.lastFrameTime);
		this.lastFrameTime = now;
		const isDone = Math.abs(gap) < SETTLED;
		this.frame = isDone ? null : requestAnimationFrame(this.step);
		this.zoomLevelValue = isDone ? this.targetZoom : this.zoomLevelValue * Math.exp(gap * share);
		this.notify(true);
	};

	private stopGlide(): void {
		if (this.frame !== null) cancelAnimationFrame(this.frame);
		this.frame = null;
	}

	private resolve(next: ZoomUpdater, previous: number): number {
		return clampZoom({
			zoomLevel: typeof next === "function" ? next(previous) : next,
			minZoom: this.config.minZoom,
		});
	}

	private findAnchor(clientX?: number): Anchor | null {
		const scroller = this.config.getTracksScrollEl();
		if (!scroller) return null;
		const pixelsPerSecond = getTimelinePixelsPerSecond({ zoomLevel: this.laidOutZoom });
		const { scrollLeft, clientWidth } = scroller;

		let x: number;
		if (clientX !== undefined) {
			x = Math.max(0, Math.min(clientWidth, clientX - scroller.getBoundingClientRect().left));
		} else {
			const playheadSeconds = this.config.getCurrentPlayheadTime() / TICKS_PER_SECOND;
			const playheadX = playheadSeconds * pixelsPerSecond - scrollLeft;
			x = playheadX >= 0 && playheadX <= clientWidth ? playheadX : clientWidth / 2;
		}
		return { seconds: (scrollLeft + x) / pixelsPerSecond, x };
	}

	reconcileInitialAndMinZoom({
		minZoom,
		initialZoom,
	}: {
		minZoom: number;
		initialZoom?: number;
	}): void {
		if (initialZoom !== undefined && !this.hasInitialized) {
			this.hasInitialized = true;
			this.setZoomLevel(clampZoom({ zoomLevel: initialZoom, minZoom }));
			return;
		}
		if (this.zoomLevelValue < minZoom) this.setZoomLevel(minZoom);
	}

	/** After the page took on a new zoom, scrolls so the anchor hasn't moved. */
	applyZoomLayout(zoomLevel: number): void {
		if (this.laidOutZoom === zoomLevel) return;
		this.laidOutZoom = zoomLevel;

		const scroller = this.config.getTracksScrollEl();
		if (!scroller) return;
		if (this.anchor) {
			const left =
				this.anchor.seconds * getTimelinePixelsPerSecond({ zoomLevel }) - this.anchor.x;
			scroller.scrollLeft = Math.max(0, left);
			const ruler = this.config.getRulerScrollEl();
			if (ruler) ruler.scrollLeft = scroller.scrollLeft;
		}
		if (this.frame === null) this.anchor = null;
		this.saveScrollPosition();
	}

	saveScrollPosition(): void {
		if (this.saveTimeout) clearTimeout(this.saveTimeout);
		this.saveTimeout = setTimeout(() => {
			this.saveTimeout = null;
			const scrollElement = this.config.getTracksScrollEl();
			if (!scrollElement) return;
			this.config.setTimelineViewState({
				zoomLevel: this.zoomLevelValue,
				scrollLeft: scrollElement.scrollLeft,
				playheadTime: this.config.getCurrentPlayheadTime(),
			});
		}, SAVE_DELAY_MS);
	}

	restoreInitialScrollIfNeeded(initialScrollLeft?: number): (() => void) | undefined {
		if (initialScrollLeft === undefined) return;
		if (this.hasRestoredScroll) return;

		const scrollElement = this.config.getTracksScrollEl();
		if (!scrollElement) return;

		const restoreScroll = () => {
			scrollElement.scrollLeft = initialScrollLeft;
			const ruler = this.config.getRulerScrollEl();
			if (ruler) ruler.scrollLeft = initialScrollLeft;
			this.hasRestoredScroll = true;
			this.anchor = null;
		};

		if (scrollElement.scrollWidth > 0) {
			restoreScroll();
			return;
		}

		const observer = new ResizeObserver(() => {
			if (scrollElement.scrollWidth > 0) {
				restoreScroll();
				observer.disconnect();
			}
		});
		observer.observe(scrollElement);
		return () => observer.disconnect();
	}

	restoreInitialPlayheadIfNeeded(initialPlayheadTime?: MediaTime): void {
		if (initialPlayheadTime === undefined) return;
		if (this.hasRestoredPlayhead) return;

		this.hasRestoredPlayhead = true;
		this.config.seek(initialPlayheadTime);
	}

	private notify(isFrame: boolean): void {
		for (const fn of this.subscribers) fn(isFrame);
	}
}
