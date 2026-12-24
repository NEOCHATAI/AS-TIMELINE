// When each piece of an animated text starts and how far along it is.

import { shuffledRanks } from "@/motion/random";
import type { TextOrder } from "./types";

/** Each piece's place in the queue, 0-1, and how many steps the queue has. */
export function pieceRanks({
	count,
	order,
	seed,
}: {
	count: number;
	order: TextOrder;
	seed: number;
}): { ranks: number[]; steps: number } {
	const middle = (count - 1) / 2;
	const place = (index: number): number => {
		switch (order) {
			case "backward":
				return count - 1 - index;
			case "center":
				return Math.abs(index - middle);
			case "edges":
				return middle - Math.abs(index - middle);
			default:
				return index;
		}
	};
	const raw =
		order === "random" ? shuffledRanks({ count, seed }) : Array.from({ length: count }, (_, index) => place(index));
	const lowest = Math.min(...raw);
	const steps = Math.max(...raw) - lowest;
	return { ranks: raw.map((value) => (steps > 0 ? (value - lowest) / steps : 0)), steps };
}

export interface PhaseTiming {
	/** Seconds from the first piece starting to the last one finishing. */
	total: number;
	/** Seconds one piece takes. */
	each: number;
	/** Seconds over which the pieces start. */
	spread: number;
}

/** `chosen` 0 keeps the preset's own pace; otherwise everything is scaled to fit it. */
export function phaseTiming({
	each,
	gap,
	steps,
	stagger,
	chosen,
	longest,
}: {
	each: number;
	gap: number;
	steps: number;
	/** 1 = the designed spread. */
	stagger: number;
	chosen: number;
	/** An automatic phase never takes longer than this. */
	longest: number;
}): PhaseTiming {
	const spread = gap * stagger * steps;
	const natural = Math.max(0.001, each + spread);
	const total = chosen > 0 ? chosen : Math.min(natural, Math.max(0.05, longest));
	const scale = total / natural;
	return { total, each: each * scale, spread: spread * scale };
}

export function squeezeTiming({ timing, total }: { timing: PhaseTiming; total: number }): PhaseTiming {
	if (total >= timing.total) return timing;
	const scale = total / timing.total;
	return { total, each: timing.each * scale, spread: timing.spread * scale };
}

export function pieceProgress({ seconds, rank, timing }: { seconds: number; rank: number; timing: PhaseTiming }): number {
	if (timing.each <= 0) return seconds >= rank * timing.spread ? 1 : 0;
	return Math.min(1, Math.max(0, (seconds - rank * timing.spread) / timing.each));
}
