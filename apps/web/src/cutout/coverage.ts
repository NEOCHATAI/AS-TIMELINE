// Which parts of a file have been cut out already.

import type { CutoutModelId, MatteFile } from "./types";

export interface Stretch {
	from: number;
	to: number;
}

/** Shorter gaps are rounding, not footage. */
const SLACK = 0.05;

/** The parts of `wanted` no matte is for, in order. */
export function missingStretches({ mattes, model, wanted }: { mattes: readonly MatteFile[]; model: CutoutModelId; wanted: Stretch }): Stretch[] {
	const known = mattes.filter((matte) => matte.model === model).toSorted((a, b) => a.from - b.from);
	const missing: Stretch[] = [];
	let at = wanted.from;
	for (const { from, to } of known) {
		if (from - at > SLACK) missing.push({ from: at, to: Math.min(from, wanted.to) });
		at = Math.max(at, to);
		if (at >= wanted.to) break;
	}
	if (wanted.to - at > SLACK) missing.push({ from: at, to: wanted.to });
	return missing.filter(({ from, to }) => to - from > SLACK);
}

/** The matte that has a moment of the file in it. Of two that do, the newer. */
export function matteAt({ mattes, model, time }: { mattes: readonly MatteFile[]; model: CutoutModelId; time: number }): MatteFile | null {
	const has = (slack: number) => mattes.findLast((matte) => matte.model === model && time >= matte.from - slack && time < matte.to + slack) ?? null;
	return has(0) ?? has(SLACK);
}
