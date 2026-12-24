// Random numbers that are the same every time for the same inputs, so scrubbing,
// playback and export all draw the same frame.

export function hash({ seed, index, salt = 0 }: { seed: number; index: number; salt?: number }): number {
	let h = (Math.imul(seed | 0, 374761393) + Math.imul(index | 0, 668265263) + Math.imul(salt | 0, 2246822519)) | 0;
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	h = Math.imul(h ^ (h >>> 16), 2654435769);
	return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** -1..1 */
export function signedHash(args: { seed: number; index: number; salt?: number }): number {
	return hash(args) * 2 - 1;
}

/** Smooth random movement around 0, about -1..1, changing `rate` times a second. */
export function noise({
	seconds,
	rate,
	seed,
	salt = 0,
}: {
	seconds: number;
	rate: number;
	seed: number;
	salt?: number;
}): number {
	const at = seconds * rate;
	const index = Math.floor(at);
	const blend = at - index;
	const smooth = blend * blend * (3 - 2 * blend);
	const from = signedHash({ seed, index, salt });
	const to = signedHash({ seed, index: index + 1, salt });
	return from + (to - from) * smooth;
}

/** A shuffled order of 0..count-1. */
export function shuffledRanks({ count, seed }: { count: number; seed: number }): number[] {
	const order = Array.from({ length: count }, (_, index) => index);
	for (let index = count - 1; index > 0; index--) {
		const other = Math.floor(hash({ seed, index }) * (index + 1));
		[order[index], order[other]] = [order[other], order[index]];
	}
	const ranks = new Array<number>(count);
	for (let rank = 0; rank < count; rank++) ranks[order[rank]] = rank;
	return ranks;
}
