import type { ParamDefinition, ParamValues } from "@/params";

/** Pixels each graphic is drawn at before it is placed on the canvas. */
export const DEFAULT_GRAPHIC_SOURCE_SIZE = 1024;

/**
 * Sizes inside a shape (stroke, corner radius) count in these units: 512 of them
 * are the canvas's short side when the shape's scale is 1.
 */
export const GRAPHIC_UNITS = 512;

export interface GraphicRenderContext {
	ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
	params: ParamValues;
	width: number;
	height: number;
}

export interface GraphicDefinition {
	id: string;
	name: string;
	keywords: string[];
	params: ParamDefinition[];
	/**
	 * Drawn at the shape's real proportions, so corners stay round and strokes even
	 * when it is stretched. Others are drawn square and then stretched.
	 */
	responsive?: boolean;
	/** Starting scale for a new clip, for shapes that make no sense as a square. */
	defaultScale?: { x: number; y: number };
	/** Left out of the shape gallery. */
	hidden?: boolean;
	/** Waited for before the first drawing, for graphics that need a file or an engine. Null when ready. */
	load?(args: { params: ParamValues }): Promise<void> | null;
	/** Settings that depend on the time or are too big to compare every frame. */
	prepare?(args: {
		params: ParamValues;
		/** Seconds into the graphic, counting what was trimmed off its start. */
		seconds: number;
		/** Seconds the clip lasts. */
		duration: number;
	}): ParamValues;
	render(context: GraphicRenderContext): void;
}

export interface GraphicInstance {
	definitionId: string;
	params: ParamValues;
}
