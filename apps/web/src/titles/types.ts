import type { ParamValues } from "@/params";

/** One clip of a title, placed and timed, ready to insert or to draw as a thumbnail. */
export interface TitleClip {
	type: "text" | "graphic";
	/** Set on graphics: which shape. */
	definitionId?: string;
	name: string;
	/** Seconds after the title starts. */
	start: number;
	/** Seconds. */
	duration: number;
	params: ParamValues;
}

export interface CanvasSize {
	width: number;
	height: number;
}
