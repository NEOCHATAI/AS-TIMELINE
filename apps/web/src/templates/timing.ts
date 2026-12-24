/** Shorter cuts than this only flicker. */
export const SHORTEST_SHOT = 0.2;

/**
 * How much of a video may be shown. Cuts move to the closest frame of the project,
 * which must not be past the video's end; the last frames are often missing anyway.
 */
export const usableSeconds = (length: number) => Math.max(length - 0.1, length / 2);

/**
 * Where in a video to start. The middle is the best guess: people press record too
 * early and stop too late. A video that is used several times gives a different
 * part each time, in order.
 */
export function pickPart({ length, seconds, use, uses }: { length: number; seconds: number; use: number; uses: number }): number {
	const spare = Math.max(0, length - seconds);
	return (spare * (use + 0.5)) / uses;
}

/**
 * The end of a shot: on the beat closest to its planned length. Without a beat in
 * reach (no music, or it has ended) the planned length is kept.
 */
export function snapToBeat({ from, seconds, longest, beats }: { from: number; seconds: number; longest: number; beats: readonly number[] }): number {
	const planned = Math.min(seconds, longest);
	const earliest = from + Math.max(SHORTEST_SHOT, planned * 0.5);
	const latest = from + Math.min(longest, Math.max(planned * 2, planned + 0.6));
	let best: number | null = null;
	for (const beat of beats) {
		if (beat < earliest || beat > latest) continue;
		if (best === null || Math.abs(beat - from - planned) < Math.abs(best - from - planned)) best = beat;
	}
	return best ?? from + planned;
}
