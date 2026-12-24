import type { NumberParamDefinition } from "@/params";
import { isAngle } from "./angles";

export interface ExpressionPreset {
	id: string;
	label: string;
	hint: string;
	expression: string;
	/** Repeats keyframes, so it needs at least two. */
	needsKeyframes?: boolean;
}

type SettingRange = Pick<NumberParamDefinition, "key" | "min" | "max" | "step" | "default">;

const isTurn = ({ key, min, max }: SettingRange) => isAngle({ name: key, min, max });

/** A movement you can see without it being wild: 40 pixels, 10 degrees, a tenth of an opacity. */
function visibleAmount(setting: SettingRange): number {
	const { min, max, step } = setting;
	if (isTurn(setting)) return 10;
	if (max !== undefined) return Number(((max - min) / 10).toPrecision(2));
	if (step >= 1) return 40;
	return step >= 0.1 ? 4 : 0.1;
}

/** Ready-made formulas, sized for the setting they go on. */
export function buildExpressionPresets({ setting }: { setting: SettingRange }): ExpressionPreset[] {
	const amount = visibleAmount(setting);
	const { min, max } = setting;
	// A setting that starts at its top can only go down from there.
	const sign = max !== undefined && setting.default >= max ? "-" : "+";
	const off = max !== undefined && !isTurn(setting) ? min : 0;
	const bounceIn =
		setting.default !== 0
			? "value * bounce(time / 0.8)"
			: `value ${setting.default === min ? "+" : "-"} ${Number((amount * 8).toPrecision(2))} * (1 - bounce(time / 0.8))`;
	return [
		{ id: "wiggle", label: "Wiggle", hint: "Shakes at random", expression: `wiggle(3, ${amount})` },
		...(isTurn(setting)
			? [{ id: "spin", label: "Spin", hint: "Keeps turning", expression: "value + time * 90" }]
			: []),
		{
			id: "pulse",
			label: "Pulse",
			hint: "Beats like a heart",
			expression: `value ${sign} abs(sin(time * 4)) * ${amount}`,
		},
		{
			id: "float",
			label: "Float",
			hint: "Drifts slowly back and forth",
			expression: `value + sin(time * 2) * ${amount}`,
		},
		{
			id: "loop",
			label: "Loop my keyframes",
			hint: "Repeats the keyframes until the clip ends",
			expression: 'loopOut("cycle")',
			needsKeyframes: true,
		},
		{ id: "bounce", label: "Bounce in", hint: "Lands with a bounce", expression: bounceIn },
		{
			id: "blink",
			label: "Blink",
			hint: "On and off twice a second",
			expression: `floor(time * 4) % 2 == 0 ? value : ${off}`,
		},
	];
}
