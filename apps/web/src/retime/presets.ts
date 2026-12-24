import type { RetimeConfig } from "@/timeline/types";
import { cleanCurve, type SpeedPoint } from "./curve";
import { clampRetimeRate } from "./rate";

export function buildConstantRetime({
	rate,
	maintainPitch = false,
}: {
	rate: number;
	maintainPitch?: boolean;
}): RetimeConfig {
	return { rate: clampRetimeRate({ rate }), maintainPitch };
}

export interface SpeedRamp {
	id: string;
	name: string;
	/** `at` is a share of the clip's footage, 0 to 1. */
	points: readonly SpeedPoint[];
}

const ramp = (id: string, name: string, ...points: Array<[at: number, rate: number]>): SpeedRamp => ({
	id,
	name,
	points: points.map(([at, rate]) => ({ at, rate })),
});

export const SPEED_RAMPS: readonly SpeedRamp[] = [
	ramp("ease-up", "Speed up", [0, 0.5], [0.35, 0.7], [1, 3]),
	ramp("ease-down", "Slow down", [0, 3], [0.65, 0.7], [1, 0.5]),
	ramp("hero", "Hero moment", [0, 2.5], [0.36, 2.5], [0.46, 0.35], [0.58, 0.35], [0.68, 2.5], [1, 2.5]),
	ramp("bullet", "Bullet time", [0, 5], [0.4, 5], [0.48, 0.2], [0.54, 0.2], [0.62, 5], [1, 5]),
	ramp("pulse", "Pulse", [0, 1], [0.15, 3], [0.3, 0.5], [0.5, 3], [0.65, 0.5], [0.85, 3], [1, 1]),
	ramp("jump-in", "Rush in", [0, 6], [0.4, 5], [0.55, 1], [1, 1]),
	ramp("jump-out", "Rush out", [0, 1], [0.45, 1], [0.6, 5], [1, 6]),
	ramp("breathe", "Breathe", [0, 1.4], [0.25, 0.6], [0.5, 1.4], [0.75, 0.6], [1, 1.4]),
];

/** A ramp fitted to a stretch of footage. */
export function fitRamp({ points, sourceSpan }: { points: readonly SpeedPoint[]; sourceSpan: number }): SpeedPoint[] | undefined {
	return cleanCurve(points.map(({ at, rate }) => ({ at: at * sourceSpan, rate })));
}
