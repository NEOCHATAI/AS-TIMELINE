/** The fastest speed that is still heard. */
export const MAX_HEARD_SPEED = 2;

const FORWARD = [1, 2, 4, 8];
const BACKWARD = [-1, -2, -4];

/** The speed after another press of L (1) or J (-1). Turning around starts at normal speed. */
export function nextSpeed({ current, direction }: { current: number; direction: 1 | -1 }): number {
	const steps = direction > 0 ? FORWARD : BACKWARD;
	return steps.find((speed) => Math.abs(speed) > current * direction) ?? steps[steps.length - 1];
}

/** "2x", or "-2x" when playing backwards. */
export function speedLabel(speed: number): string {
	return `${speed < 0 ? "\u2212" : ""}${Math.abs(speed)}x`;
}
