// Arithmetic for taking pieces out of clips and closing the gaps, in whole
// ticks. No runtime imports from the app, so it can be tested on its own.

export interface TickRange {
	start: number;
	end: number;
}

/** Sorted, joined where they touch, and limited to `within`. */
export function normalizeRanges(ranges: readonly TickRange[], within?: TickRange): TickRange[] {
	const out: TickRange[] = [];
	const limited = ranges
		.map(({ start, end }) => ({
			start: within ? Math.max(start, within.start) : start,
			end: within ? Math.min(end, within.end) : end,
		}))
		.filter(({ start, end }) => end > start)
		.sort((a, b) => a.start - b.start);
	for (const range of limited) {
		const last = out.at(-1);
		if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
		else out.push({ ...range });
	}
	return out;
}

/** What is left of `whole` after taking `cuts` out. */
export function keptRanges(whole: TickRange, cuts: readonly TickRange[]): TickRange[] {
	const kept: TickRange[] = [];
	let at = whole.start;
	for (const cut of normalizeRanges(cuts, whole)) {
		if (cut.start > at) kept.push({ start: at, end: cut.start });
		at = cut.end;
	}
	if (whole.end > at) kept.push({ start: at, end: whole.end });
	return kept;
}

/** Where a moment ends up once the cuts before it are closed. */
export function closeGaps(time: number, cuts: readonly TickRange[]): number {
	let removed = 0;
	for (const { start, end } of cuts) {
		if (start >= time) break;
		removed += Math.min(time, end) - start;
	}
	return time - removed;
}

/** Shrinks a pause to whole frames, so cut pictures and sound stay in step. */
export function alignInside(range: TickRange, ticksPerFrame: number): TickRange | null {
	const start = Math.round(Math.ceil(range.start / ticksPerFrame - 1e-6) * ticksPerFrame) + 0;
	const end = Math.round(Math.floor(range.end / ticksPerFrame + 1e-6) * ticksPerFrame);
	return end > start ? { start, end } : null;
}

/**
 * New starts for clips that only move along when cuts elsewhere close. A clip
 * never runs into the one before it, even when that one could not get shorter.
 */
export function shiftClips(
	clips: readonly { id: string; start: number; duration: number }[],
	cuts: readonly TickRange[],
): Map<string, number> {
	const starts = new Map<string, number>();
	let free = 0;
	for (const clip of [...clips].sort((a, b) => a.start - b.start)) {
		const start = Math.max(free, closeGaps(clip.start, cuts));
		starts.set(clip.id, start);
		free = start + clip.duration;
	}
	return starts;
}
