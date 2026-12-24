export type CutoutModelId = "people" | "anything";

/** How a clip uses the cut-out of its file. */
export interface ClipCutout {
	model: CutoutModelId;
	/** -100 to 100: shrinks or grows what is kept. */
	grow: number;
	/** 0 to 100: how gradual the edge is. */
	soften: number;
	/** Keeps the background and takes the subject out. */
	isInverted: boolean;
}

/** What to keep of a stretch of a video, as a small black and white film: white stays. */
export interface MatteFile {
	id: string;
	model: CutoutModelId;
	/** The stretch of the video it is for, in seconds. The film itself starts at 0. */
	from: number;
	to: number;
	file: File;
}

export const DEFAULT_CUTOUT: Omit<ClipCutout, "model"> = { grow: 0, soften: 10, isInverted: false };
