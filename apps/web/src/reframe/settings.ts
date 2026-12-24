// Changes a setting together with everything that moves it: its keyframes and
// its formula keep their timing and only get other numbers.

import { setChannel } from "@/animation/keyframes";
import { isLeafChannelData } from "@/animation/channel-data";
import { hasExpression } from "@/animation/expression-channel";
import { isScalarChannel } from "@/animation/interpolation";
import type { ElementAnimations, ScalarAnimationChannel, ScalarAnimationKey } from "@/animation/types";
import { findExpressionProblem } from "@/expressions/evaluate";
import type { ParamValues } from "@/params";

/** What a clip's settings are kept in. */
export interface Settings {
	params: ParamValues;
	animations?: ElementAnimations;
}

export function channelOf({ animations }: Pick<Settings, "animations">, path: string): ScalarAnimationChannel | null {
	const data = animations?.[path];
	return isLeafChannelData(data) && isScalarChannel(data) ? data : null;
}

/** Every value the setting takes becomes `value * times + plus`. */
export function adjustSetting({ settings, path, fallback, times = 1, plus = 0 }: { settings: Settings; path: string; fallback: number; times?: number; plus?: number }): Settings {
	if (times === 1 && plus === 0) return settings;
	const channel = channelOf(settings, path);
	if (hasExpression(channel ?? undefined)) {
		const expression = wrapped({ expression: channel?.expression ?? "", times, plus });
		// The formula reads the keyframes and the plain setting, so those stay as they are.
		return expression && channel ? { ...settings, animations: setChannel({ animations: settings.animations, propertyPath: path, channel: { ...channel, expression } }) } : settings;
	}
	const base = settings.params[path];
	const params = { ...settings.params, [path]: tidy((typeof base === "number" ? base : fallback) * times + plus) };
	if (!channel) return { ...settings, params };
	const moved = (handle: ScalarAnimationKey["leftHandle"]) => handle && { ...handle, dv: handle.dv * times };
	const keys = channel.keys.map((key) => ({ ...key, value: tidy(key.value * times + plus), leftHandle: moved(key.leftHandle), rightHandle: moved(key.rightHandle) }));
	return { ...settings, params, animations: setChannel({ animations: settings.animations, propertyPath: path, channel: { ...channel, keys } }) };
}

/** Rounded to where nobody can see it, so the panel shows clean numbers. */
export const tidy = (value: number): number => Math.round(value * 1000) / 1000 + 0;

/** A formula around a formula. One of several lines has its answer in the last. */
function wrapped({ expression, times, plus }: { expression: string; times: number; plus: number }): string | null {
	const around = (inner: string) => `(${inner.trim()}) * ${tidy(times)} + ${plus < 0 ? `(${tidy(plus)})` : tidy(plus)}`;
	const last = expression.trimEnd().replace(/;$/, "").lastIndexOf(";") + 1;
	const candidates = [around(expression), `${expression.slice(0, last)} ${around(expression.slice(last).trimEnd().replace(/;$/, ""))}`];
	return candidates.find((candidate) => findExpressionProblem({ expression: candidate }) === null) ?? null;
}
