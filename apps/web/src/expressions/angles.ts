const FULL_TURN = 360;
const ANGLE_NAME = /(?:rotate|rotation|angle|hue)$/i;

export interface SettingLimits {
	min?: number;
	max?: number;
}

/** A setting that goes round: past its end it starts again, so a spin never has to stop. */
export function isAngle({ name, min, max }: SettingLimits & { name: string }): boolean {
	if (min === undefined || max === undefined || max <= min) return false;
	return (max - min) % FULL_TURN === 0 && ANGLE_NAME.test(name);
}

/** Angles go round; anything else stops at its limits, so a wild formula can't ask for a blur of a million. */
export function keepWithinLimits({
	name,
	min = Number.NEGATIVE_INFINITY,
	max = Number.POSITIVE_INFINITY,
	value,
}: SettingLimits & { name: string; value: number }): number {
	if (value >= min && value <= max) return value;
	if (!isAngle({ name, min, max })) return Math.max(min, Math.min(max, value));
	return value > max
		? value - Math.ceil((value - max) / FULL_TURN) * FULL_TURN
		: value + Math.ceil((min - value) / FULL_TURN) * FULL_TURN;
}
