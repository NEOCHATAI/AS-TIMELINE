// Small helpers the designs share.

import { GRADE_PRESETS } from "@/grading/presets";
import type { ParamValues } from "@/params";
import type { CanvasShape, Cell, EffectStep, Frame, PlanTransition, Shot } from "../types";

/** The colour of one of the app's looks. */
export function grade(id: string): EffectStep[] {
	return GRADE_PRESETS.find((preset) => preset.id === id)?.steps ?? [];
}

export const cut = (type: string, seconds: number): PlanTransition => ({ type, seconds });

/** One thing out of a list, going round and round. */
export const nth = <T>(list: readonly T[], index: number): T => list[index % list.length];

export const loop = (id: string, intensity = 100, speed = 100): ParamValues => ({ "motion.loop": id, "motion.loop.intensity": intensity, "motion.loop.speed": speed });

export const enter = (id: string, seconds = 0, intensity = 100): ParamValues => ({ "motion.in": id, "motion.in.duration": seconds, "motion.in.intensity": intensity });

export interface Round {
	/** How many clips it uses up. */
	takes: number;
	/** `first` is the number of its first clip, `round` counts the shots made so far. */
	make(args: { first: number; round: number }): Shot | Shot[];
}

/**
 * Repeats a pattern until every clip had its turn. A round that needs more clips
 * than are left is skipped for one that fits.
 */
export function pattern({ count, first = 0, rounds }: { count: number; first?: number; rounds: readonly Round[] }): Shot[] {
	const shots: Shot[] = [];
	let next = first;
	let round = 0;
	while (next < count) {
		const left = count - next;
		const inOrder = rounds.map((_, index) => nth(rounds, round + index));
		const choice = inOrder.find(({ takes }) => takes <= left) ?? inOrder[0];
		shots.push(...[choice.make({ first: next, round })].flat());
		next += choice.takes;
		round += 1;
	}
	return shots;
}

const GAP = 0.006;

/** Side by side on wide canvases, on top of each other on tall ones. */
export function strips({ parts, shape }: { parts: number; shape: CanvasShape }): Cell[] {
	return Array.from({ length: parts }, (_, index) => {
		const middle = (index + 0.5) / parts;
		const size = 1 / parts - GAP;
		return shape === "tall" ? { x: 0.5, y: middle, width: 1, height: size } : { x: middle, y: 0.5, width: size, height: 1 };
	});
}

export function grid({ columns, rows }: { columns: number; rows: number }): Cell[] {
	return Array.from({ length: columns * rows }, (_, index) => ({
		x: ((index % columns) + 0.5) / columns,
		y: (Math.floor(index / columns) + 0.5) / rows,
		width: 1 / columns - GAP,
		height: 1 / rows - GAP,
	}));
}

/** The same clip, blurred and darker, filling the canvas behind a smaller picture. */
export const backdrop = ({ clip, look }: { clip: number; look?: ParamValues }): Frame => ({
	clip,
	isBackdrop: true,
	// Past the edges, where the blur would let the background through.
	cell: { x: 0.5, y: 0.5, width: 1.12, height: 1.12 },
	effects: [
		{ type: "blur", params: { intensity: 100 } },
		{ type: "grade-basic", params: { exposure: -0.7, saturation: 90 } },
	],
	look,
});
