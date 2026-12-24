// The shapes a timeline can be turned into.

import type { TCanvasSize } from "@/project/types";

export const REFRAME_SHAPES = ["9:16", "4:5", "1:1"] as const;
export type ReframeShape = (typeof REFRAME_SHAPES)[number];

/** Height for a width of 1. */
const HEIGHT: Record<ReframeShape, number> = { "9:16": 16 / 9, "4:5": 5 / 4, "1:1": 1 };

const even = (value: number) => Math.round(value / 2) * 2;

/** As sharp as the timeline it comes from: a 4K edit gives a 2160 wide copy. */
export function canvasFor({ shape, from }: { shape: ReframeShape; from: TCanvasSize }): TCanvasSize {
	const width = even(Math.min(from.width, from.height));
	return { width, height: even(width * HEIGHT[shape]) };
}

export const isSameShape = (a: TCanvasSize, b: TCanvasSize): boolean => Math.abs(a.width / a.height - b.width / b.height) < 0.01;

/** How much of each side of the picture titles stay out of, as a share of its width or height. */
export interface SafeArea {
	side: number;
	top: number;
	bottom: number;
}

/** Apps for upright video lay names, captions and buttons over the bottom, and tabs over the top. */
export const safeAreaOf = ({ width, height }: TCanvasSize): SafeArea => (height / width > 1.5 ? { side: 0.08, top: 0.1, bottom: 0.18 } : { side: 0.06, top: 0.06, bottom: 0.08 });
