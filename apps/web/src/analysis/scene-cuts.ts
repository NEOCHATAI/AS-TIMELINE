// Finds the cuts in finished footage: a frame counts as the start of a new shot
// when it differs from the one before far more than its neighbours do, so fast
// movement and flicker don't trigger it.

export const FRAME_WIDTH = 48;
export const FRAME_HEIGHT = 27;

/** How different two small RGBA pictures are, 0..1. */
export function frameDifference(a: ArrayLike<number>, b: ArrayLike<number>): number {
	let total = 0;
	const pixels = a.length / 4;
	for (let i = 0; i < a.length; i += 4) {
		total += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
	}
	return total / (pixels * 3 * 255);
}

export function cutsFromDifferences({
	differences,
	times,
	sensitivity = 0.5,
	minShotSeconds = 0.4,
}: {
	/** differences[i] compares frame i with frame i - 1; the first is 0. */
	differences: readonly number[];
	times: readonly number[];
	/** 0 finds only hard cuts, 1 also finds soft ones. */
	sensitivity?: number;
	minShotSeconds?: number;
}): number[] {
	const floor = 0.16 - 0.12 * sensitivity;
	const ratio = 5 - 3 * sensitivity;
	const reach = 6;
	const cuts: number[] = [];
	for (let i = 1; i < differences.length; i++) {
		const here = differences[i];
		if (here < floor) continue;
		let sum = 0;
		let count = 0;
		let isPeak = true;
		for (let j = Math.max(1, i - reach); j <= Math.min(differences.length - 1, i + reach); j++) {
			if (j === i) continue;
			if (Math.abs(j - i) <= 2 && differences[j] > here) isPeak = false;
			sum += differences[j];
			count++;
		}
		const around = count > 0 ? sum / count : 0;
		if (!isPeak || here < around * ratio) continue;
		if (times[i] - (cuts.at(-1) ?? times[0]) < minShotSeconds) continue;
		cuts.push(times[i]);
	}
	return cuts;
}
