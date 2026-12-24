import { prefersReducedMotion } from "@/utils/browser";

/** Time for the glide to cover about two thirds of what is left. */
const GLIDE_MS = 55;
const NOTCH_MIN_PX = 50;

/** One click of a mouse wheel, as opposed to the steady stream of a trackpad. */
export function isWheelNotch(event: WheelEvent): boolean {
	const delta = Math.max(Math.abs(event.deltaX), Math.abs(event.deltaY));
	return event.deltaMode !== 0 || delta >= NOTCH_MIN_PX;
}

/** Share of the remaining distance to cover in a frame of `elapsedMs`. */
export function glideShare(elapsedMs: number): number {
	return 1 - Math.exp(-Math.max(1, Math.min(64, elapsedMs)) / GLIDE_MS);
}

/** Turns the jumps of a mouse wheel into a glide. */
export class SmoothScroll {
	private frame: number | null = null;
	private lastTime = 0;
	private target = { left: 0, top: 0 };
	/** Kept here because the element rounds its own, which would stall slow steps. */
	private position = { left: 0, top: 0 };

	constructor(
		private readonly deps: {
			getElement: () => HTMLElement | null;
			/** Runs in the same frame, for whatever has to move along. */
			onMove: () => void;
		},
	) {}

	by({ x, y, isGliding }: { x: number; y: number; isGliding: boolean }): void {
		const element = this.deps.getElement();
		if (!element) return;
		if (this.frame === null) {
			this.position = { left: element.scrollLeft, top: element.scrollTop };
			this.target = this.position;
		}

		this.target = {
			left: clamp(this.target.left + x, element.scrollWidth - element.clientWidth),
			top: clamp(this.target.top + y, element.scrollHeight - element.clientHeight),
		};
		if (!isGliding || prefersReducedMotion()) {
			this.stop();
			element.scrollLeft = this.target.left;
			element.scrollTop = this.target.top;
			this.deps.onMove();
			return;
		}
		if (this.frame !== null) return;
		this.lastTime = performance.now();
		this.frame = requestAnimationFrame(this.step);
	}

	stop(): void {
		if (this.frame !== null) cancelAnimationFrame(this.frame);
		this.frame = null;
	}

	private step = (now: number): void => {
		const element = this.deps.getElement();
		if (!element) {
			this.frame = null;
			return;
		}
		const share = glideShare(now - this.lastTime);
		this.lastTime = now;
		const left = this.target.left - this.position.left;
		const top = this.target.top - this.position.top;
		const isDone = Math.abs(left) < 0.5 && Math.abs(top) < 0.5;
		this.position = isDone
			? this.target
			: { left: this.position.left + left * share, top: this.position.top + top * share };
		element.scrollLeft = this.position.left;
		element.scrollTop = this.position.top;
		this.frame = isDone ? null : requestAnimationFrame(this.step);
		this.deps.onMove();
	};
}

function clamp(value: number, max: number): number {
	return Math.max(0, Math.min(Math.max(0, max), value));
}
