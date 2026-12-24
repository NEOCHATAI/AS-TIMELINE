// Fits what is read to the times of the titles it is read from. Times in seconds.

/** Faster than this is hard to follow, so the rest starts a little later instead. */
const MOST_FASTER = 1.5;
const FASTEST = 2;
/** Titles that come up together are read one after the other, not in a rush. */
const TOGETHER_SECONDS = 0.3;

export interface Line {
	/** When its title comes up. */
	start: number;
	/** How long reading it takes. */
	seconds: number;
}

/** The speed for each line, so it is done when the next title comes up. Lines are in order of time. */
export function speedsFor({ lines, rate }: { lines: readonly Line[]; rate: number }): number[] {
	return lines.map(({ start, seconds }, index) => {
		const next = lines[index + 1];
		if (!next) return rate;
		const room = next.start - start;
		if (room < TOGETHER_SECONDS || seconds <= room) return rate;
		// A little more than needed, as a voice doesn't keep to its speed exactly.
		return Math.min(FASTEST, rate * MOST_FASTER, rate * (seconds / room) * 1.04);
	});
}

/** When each line starts: with its title, or as soon as the line before is done. */
export function startsFor({ lines }: { lines: readonly Line[] }): number[] {
	let free = 0;
	return lines.map(({ start, seconds }) => {
		const at = Math.max(start, free);
		free = at + seconds;
		return at;
	});
}
