import { getEffectiveRateAtSeconds, getSourceSecondsAtClipSeconds } from "@/retime/resolve";
import type { RetimeConfig } from "@/timeline/types";

export interface FilmstripTile {
	/** Left edge, in pixels from the start of the clip. */
	x: number;
	/** The source frame to show there, in whole milliseconds. */
	timeMs: number;
}

/**
 * The thumbnail slots of a clip that fall inside a pixel range. Each shows a
 * frame from its own stretch of the clip: the first one the clip's first frame.
 * Times snap to a power-of-two grid so zooming reuses frames already decoded.
 */
export function filmstripTiles({
	fromPx,
	toPx,
	clipWidthPx,
	tileWidthPx,
	pixelsPerSecond,
	sourceStartSec,
	sourceDurationSec,
	retime,
}: {
	fromPx: number;
	toPx: number;
	clipWidthPx: number;
	tileWidthPx: number;
	pixelsPerSecond: number;
	sourceStartSec: number;
	sourceDurationSec: number;
	retime?: RetimeConfig;
}): FilmstripTile[] {
	if (tileWidthPx <= 0 || pixelsPerSecond <= 0 || toPx <= fromPx) return [];

	const sourceSeconds = (clipSeconds: number) => getSourceSecondsAtClipSeconds({ clipSeconds, retime });
	const lastFrame = Math.max(0, sourceDurationSec - 0.05);

	const first = Math.max(0, Math.floor(fromPx / tileWidthPx));
	const end = Math.ceil(Math.min(toPx, clipWidthPx) / tileWidthPx);

	const tiles: FilmstripTile[] = [];
	for (let index = first; index < end; index++) {
		const x = index * tileWidthPx;
		const clipSeconds = x / pixelsPerSecond;
		const perTile = (tileWidthPx / pixelsPerSecond) * getEffectiveRateAtSeconds({ clipSeconds, retime });
		const step = 2 ** Math.floor(Math.log2(Math.max(perTile, 1 / 120)));
		const played = sourceStartSec + sourceSeconds(clipSeconds);
		const exact = retime?.reverse ? sourceDurationSec - played : played;
		const snapped = index === 0 ? exact : Math.ceil(exact / step - 1e-6) * step;
		tiles.push({ x, timeMs: Math.round(Math.min(lastFrame, Math.max(0, snapped)) * 1000) });
	}
	return tiles;
}
