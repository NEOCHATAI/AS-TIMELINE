// Tracking gives a value for every frame. Most of them lie on a line between
// their neighbours, and leaving those out keeps the clip's keyframes workable.

export interface TimedValue {
	time: number;
	value: number;
}

/** Keeps the fewest points whose straight lines stay within `tolerance` of all of them. */
export function simplify({ points, tolerance }: { points: readonly TimedValue[]; tolerance: number }): TimedValue[] {
	if (points.length <= 2) return [...points];
	const kept = new Set([0, points.length - 1]);
	const stretches: Array<[number, number]> = [[0, points.length - 1]];
	for (let stretch = stretches.pop(); stretch; stretch = stretches.pop()) {
		const [from, to] = stretch;
		const first = points[from];
		const slope = (points[to].value - first.value) / Math.max(1e-9, points[to].time - first.time);
		let worst = { index: -1, distance: tolerance };
		for (let index = from + 1; index < to; index++) {
			const { time, value } = points[index];
			const distance = Math.abs(value - (first.value + slope * (time - first.time)));
			if (distance > worst.distance) worst = { index, distance };
		}
		if (worst.index < 0) continue;
		kept.add(worst.index);
		stretches.push([from, worst.index], [worst.index, to]);
	}
	return points.filter((_, index) => kept.has(index));
}

/** A flat line needs no keyframes at all. */
export function isStill({ points, tolerance }: { points: readonly TimedValue[]; tolerance: number }): boolean {
	const values = points.map(({ value }) => value);
	return values.length === 0 || Math.max(...values) - Math.min(...values) <= tolerance;
}
