// Which part of the canvas a thumbnail shows. A small name in a corner is brought
// closer, so it can be read at thumbnail size.

import type { CanvasSize } from "./types";

export interface ViewBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** The smallest share of the canvas a thumbnail zooms in to. */
const CLOSEST = 0.34;

export function fitViewBox({ content, canvas, aspect, margin = 0.12 }: { content: ViewBox | null; canvas: CanvasSize; aspect: number; margin?: number }): ViewBox {
	// The whole canvas, letterboxed into the thumbnail's shape.
	const widest = Math.max(canvas.width, canvas.height * aspect);
	const whole = { x: (canvas.width - widest) / 2, y: (canvas.height - widest / aspect) / 2, width: widest, height: widest / aspect };
	if (!content) return whole;
	const width = Math.min(widest, Math.max(content.width * (1 + margin * 2), content.height * (1 + margin * 2) * aspect, canvas.width * CLOSEST));
	const height = width / aspect;
	if (width >= canvas.width * 0.94 && height >= canvas.height * 0.94) return whole;
	return { x: content.x + (content.width - width) / 2, y: content.y + (content.height - height) / 2, width, height };
}
