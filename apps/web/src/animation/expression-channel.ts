// Formulas on a setting: a scalar channel can carry one next to its keyframes,
// or without any. This file is the bridge between channels and src/expressions.

import type {
	ChannelData,
	ElementAnimations,
	ScalarAnimationChannel,
	ScalarAnimationKey,
} from "@/animation/types";
import { keepWithinLimits } from "@/expressions/angles";
import { evaluateExpression } from "@/expressions/evaluate";
import { type MediaTime, addMediaTime, TICKS_PER_SECOND, ZERO_MEDIA_TIME } from "@/wasm";
import { isLeafChannelData } from "./channel-data";
import { getScalarChannelValueAtTime } from "./interpolation";

export type ExpressionChannel = ScalarAnimationChannel & { expression: string };

/** Used by `frame` and `fps` when nobody said what the project runs at. */
const DEFAULT_FPS = 30;

export function hasExpression(data: ChannelData | undefined): data is ExpressionChannel {
	return isLeafChannelData(data) && "expression" in data && Boolean(data.expression);
}

/** The formula on a setting, or an empty string. */
export function getPathExpression({
	animations,
	propertyPath,
}: {
	animations: ElementAnimations | undefined;
	propertyPath: string;
}): string {
	const data = animations?.[propertyPath];
	return hasExpression(data) ? data.expression : "";
}

/**
 * The channel with other keyframes. Everything else stays, except the copy of
 * the keyframes from before a cut: once they are edited, what you see is what loops.
 */
export function withChannelKeys({
	channel,
	keys,
}: {
	channel: ScalarAnimationChannel;
	keys: ScalarAnimationKey[];
}): ScalarAnimationChannel {
	const { expressionContext, ...rest } = channel;
	if (!expressionContext) return { ...rest, keys };
	const { keys: _, ...context } = expressionContext;
	return { ...rest, keys, expressionContext: context };
}

/** The keyframes a formula works with, and how far their times are behind the formula's clock. */
function getSourceCurve({ channel }: { channel: ScalarAnimationChannel }) {
	const { expressionContext: context, extrapolation, keys } = channel;
	return context?.keys
		? { curve: { keys: context.keys, extrapolation }, lag: 0 }
		: { curve: channel, lag: context?.offset ?? 0 };
}

/** The setting without its formula: what `value` is, and what the panel lets you change. */
export function getKeyframedValueAtTime({
	channel,
	time,
	fallbackValue,
}: {
	channel: ScalarAnimationChannel;
	/** Ticks from the clip's start. */
	time: number;
	fallbackValue: number;
}): number {
	const { curve, lag } = getSourceCurve({ channel });
	return getScalarChannelValueAtTime({
		channel: curve,
		time: time + (channel.expressionContext?.offset ?? 0) - lag,
		fallbackValue,
	});
}

export function resolveExpressionValue({
	channel,
	propertyPath,
	localTime,
	value,
}: {
	channel: ExpressionChannel;
	propertyPath: string;
	/** Ticks from the clip's start. */
	localTime: number;
	/** The setting without the formula, at that time. */
	value: number;
}): number {
	const context = channel.expressionContext ?? {};
	const { curve, lag } = getSourceCurve({ channel });
	const result = evaluateExpression({
		expression: channel.expression,
		scope: {
			time: (localTime + (context.offset ?? 0)) / TICKS_PER_SECOND,
			value,
			duration: (context.duration ?? 0) / TICKS_PER_SECOND,
			fps: context.fps ?? DEFAULT_FPS,
			seed: propertyPath,
			// Whole ticks: a hair before a keyframe would still read the one before it.
			valueAtTime: (time) =>
				Number.isFinite(time)
					? getScalarChannelValueAtTime({
							channel: curve,
							time: Math.round(time * TICKS_PER_SECOND) - lag,
							fallbackValue: value,
						})
					: Number.NaN,
			keyframeRange: () => {
				if (curve.keys.length < 2) return null;
				const times = curve.keys.map((key) => key.time + lag);
				return {
					first: Math.min(...times) / TICKS_PER_SECOND,
					last: Math.max(...times) / TICKS_PER_SECOND,
				};
			},
		},
	});
	return keepWithinLimits({ name: propertyPath, min: context.min, max: context.max, value: result });
}

/**
 * Puts the formula back on one half of a cut channel. If the cut took keyframes
 * away, the half also remembers the whole curve, so `value` and loops go on as
 * if nothing had happened.
 */
export function carryExpression({
	channel,
	keys,
	startsAt,
}: {
	channel: ExpressionChannel;
	/** The half's own keyframes. */
	keys: ScalarAnimationKey[];
	/** Where the half starts, in ticks from the uncut clip's start. */
	startsAt: MediaTime;
}): ExpressionChannel {
	const context = channel.expressionContext ?? {};
	const offset = context.offset ?? ZERO_MEDIA_TIME;
	const isWhole =
		keys.length === channel.keys.length && keys.every((key, index) => key.id === channel.keys[index].id);
	return {
		...channel,
		keys,
		expressionContext: {
			...context,
			offset: addMediaTime({ a: offset, b: startsAt }),
			keys: isWhole
				? context.keys
				: (context.keys ??
					channel.keys.map((key) => ({ ...key, time: addMediaTime({ a: key.time, b: offset }) }))),
		},
	};
}

/** Tells every formula on a clip that the clip now has another length. */
export function updateExpressionDurations({
	animations,
	duration,
}: {
	animations: ElementAnimations | undefined;
	duration: MediaTime;
}): ElementAnimations | undefined {
	if (!animations) return undefined;
	return Object.fromEntries(
		Object.entries(animations).map(([propertyPath, data]) => {
			if (!hasExpression(data)) return [propertyPath, data];
			const context = data.expressionContext ?? {};
			return [
				propertyPath,
				{
					...data,
					expressionContext: {
						...context,
						duration: addMediaTime({ a: context.offset ?? ZERO_MEDIA_TIME, b: duration }),
					},
				},
			];
		}),
	);
}
