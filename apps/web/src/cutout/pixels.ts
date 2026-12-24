// Pictures to numbers and back, for the networks.

/** RGBA pixels as the three colour planes a network reads. */
export function toPlanes({
	rgba,
	mean,
	deviation,
}: {
	rgba: Uint8ClampedArray;
	mean: readonly [number, number, number];
	deviation: readonly [number, number, number];
}): Float32Array {
	const count = rgba.length >> 2;
	const planes = new Float32Array(count * 3);
	for (let channel = 0; channel < 3; channel++) {
		const [shift, scale] = [mean[channel], 1 / (255 * deviation[channel])];
		const offset = shift / deviation[channel];
		const start = channel * count;
		for (let i = 0, p = channel; i < count; i++, p += 4) planes[start + i] = rgba[p] * scale - offset;
	}
	return planes;
}

/** What a network answered, as 0 (background) to 1 (subject). */
export function toShares({ values, isRaw }: { values: ArrayLike<number>; isRaw: boolean }): Float32Array {
	const shares = new Float32Array(values.length);
	for (let i = 0; i < shares.length; i++) {
		const value = isRaw ? 1 / (1 + Math.exp(-values[i])) : values[i];
		shares[i] = value > 0 ? Math.min(1, value) : 0;
	}
	return shares;
}

export function toGrey({ shares, into }: { shares: Float32Array; into: Uint8ClampedArray }): void {
	for (let i = 0, p = 0; i < shares.length; i++, p += 4) {
		into[p] = into[p + 1] = into[p + 2] = Math.round(shares[i] * 255);
		into[p + 3] = 255;
	}
}

/** Neighbours this close agree, and a picture this far from both is a flicker. */
const AGREE = 0.1;

/**
 * Networks look at one picture at a time, so edges flicker. Where the pictures
 * before and after agree with each other but not with this one, this one is
 * wrong. ("One-frame delay", from the MODNet paper.)
 */
export function withoutFlicker({ before, now, after }: { before: Float32Array; now: Float32Array; after: Float32Array }): Float32Array {
	const result = now.slice();
	for (let i = 0; i < now.length; i++) {
		if (Math.abs(before[i] - after[i]) < AGREE && Math.abs(now[i] - before[i]) > AGREE && Math.abs(now[i] - after[i]) > AGREE) {
			result[i] = (before[i] + after[i]) / 2;
		}
	}
	return result;
}
