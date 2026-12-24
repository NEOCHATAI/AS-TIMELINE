import { type RefObject, useEffect } from "react";
import { heldTool, type TrimTool } from "@/editing/trim-drag";

/** A black line with a white edge, so it shows on any clip. */
const cursor = (path: string): string => {
	const line = (color: string, width: number) =>
		`<path d='${path}' fill='none' stroke='${color}' stroke-width='${width}' stroke-linecap='round' stroke-linejoin='round'/>`;
	const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32'>${line("white", 5)}${line("black", 2)}</svg>`;
	return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 16 16, ew-resize`;
};

const CURSORS: Record<TrimTool, string> = {
	// Arrows inside the clip's edges: what it shows moves.
	slip: cursor("M5 9v14M27 9v14M10 16h12M13 13l-3 3 3 3M19 13l3 3-3 3"),
	// Arrows outside a clip: the clip moves between its neighbours.
	slide: cursor("M12 10h8v12h-8zM8 16H3M6 13l-3 3 3 3M24 16h5M26 13l3 3-3 3"),
};

/**
 * Shows on the timeline which tool a drag would use while Alt is held. It writes
 * to the element itself: pressing a key must not draw every clip again.
 */
export function useTrimCursor({ timelineRef, isTrimming }: { timelineRef: RefObject<HTMLElement | null>; isTrimming: boolean }): void {
	useEffect(() => {
		const timeline = timelineRef.current;
		// The tool is chosen when a drag starts, so letting go of Alt doesn't change it.
		if (!timeline || isTrimming) return;

		const show = (tool: TrimTool | null) => {
			if ((timeline.dataset.trim ?? null) === tool) return;
			if (tool) {
				timeline.dataset.trim = tool;
				timeline.style.setProperty("--trim-cursor", CURSORS[tool]);
			} else {
				delete timeline.dataset.trim;
			}
		};
		const update = (event: KeyboardEvent | MouseEvent) => show(heldTool(event));
		const clear = () => show(null);

		window.addEventListener("keydown", update);
		window.addEventListener("keyup", update);
		window.addEventListener("blur", clear);
		// Alt may already be down when the window gets the focus back.
		timeline.addEventListener("mousemove", update);
		return () => {
			window.removeEventListener("keydown", update);
			window.removeEventListener("keyup", update);
			window.removeEventListener("blur", clear);
			timeline.removeEventListener("mousemove", update);
		};
	}, [timelineRef, isTrimming]);
}