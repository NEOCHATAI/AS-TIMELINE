"use client";

import { useEditor } from "@/editor/use-editor";
import {
	buildGraphicParamPath,
	getKeyframeAtTime,
	getPathExpression,
	hasKeyframesForPath,
	resolveValueBeforeExpression,
	upsertPathKeyframe,
} from "@/animation";
import { isLeafChannelData } from "@/animation/channel-data";
import type {
	AnimationPath,
	ElementAnimations,
} from "@/animation/types";
import {
	coerceParamValue,
	getParamChannelLayout,
	type ParamDefinition,
	type ParamValue,
} from "@/params";
import { findTrackInSceneTracks, type TimelineElement } from "@/timeline";
import { resolveAnimationTarget } from "@/timeline/animation-targets";
import type { MediaTime } from "@/wasm";

/** What the formula button needs to know about its row. */
export interface FormulaSetting {
	trackId: string;
	elementId: string;
	propertyPath: AnimationPath;
	localTime: MediaTime;
	expression: string;
	/** What the setting is without its formula: that part can still be edited. Null when there is no formula. */
	ownValue: ParamValue | null;
	keyframeCount: number;
}

/** The setting comes along with the toggle, so every panel with a keyframe button gets a formula button too. */
export type KeyframeToggleHandler = (() => void) & { formula?: FormulaSetting };

export interface KeyframedParamPropertyResult {
	hasAnimatedKeyframes: boolean;
	isKeyframedAtTime: boolean;
	keyframeIdAtTime: string | null;
	onPreview: (value: number | string | boolean) => void;
	onCommit: () => void;
	toggleKeyframe: KeyframeToggleHandler;
}

export function useKeyframedParamProperty({
	param,
	trackId,
	elementId,
	animations,
	propertyPath,
	localTime,
	isPlayheadWithinElementRange,
	resolvedValue,
	buildBaseUpdates,
}: {
	param: ParamDefinition;
	trackId: string;
	elementId: string;
	animations: ElementAnimations | undefined;
	propertyPath?: AnimationPath;
	localTime: MediaTime;
	isPlayheadWithinElementRange: boolean;
	resolvedValue: number | string | boolean;
	buildBaseUpdates: ({
		value,
	}: {
		value: number | string | boolean;
	}) => Partial<TimelineElement>;
}): KeyframedParamPropertyResult {
	const editor = useEditor();
	const resolvedPropertyPath =
		propertyPath ?? buildGraphicParamPath({ paramKey: param.key });
	const hasAnimatedKeyframes = hasKeyframesForPath({
		animations,
		propertyPath: resolvedPropertyPath,
	});
	const keyframeAtTime = isPlayheadWithinElementRange
		? getKeyframeAtTime({
				animations,
				propertyPath: resolvedPropertyPath,
				time: localTime,
			})
		: null;
	const keyframeIdAtTime = keyframeAtTime?.id ?? null;
	const isKeyframedAtTime = keyframeAtTime !== null;
	const shouldUseAnimatedChannel =
		hasAnimatedKeyframes && isPlayheadWithinElementRange;
	const channel = animations?.[resolvedPropertyPath];
	const expression = getPathExpression({
		animations,
		propertyPath: resolvedPropertyPath,
	});
	const ownValue = useOwnValue({
		isNeeded: expression !== "",
		trackId,
		elementId,
		propertyPath: resolvedPropertyPath,
		localTime,
	});

	const previewValue: KeyframedParamPropertyResult["onPreview"] = (value) => {
		if (shouldUseAnimatedChannel) {
			editor.timeline.previewElements({
				updates: [
					{
						trackId,
						elementId,
						updates: {
							animations: upsertPathKeyframe({
								animations,
								propertyPath: resolvedPropertyPath,
								time: localTime,
								value,
								channelLayout: getParamChannelLayout({ param }),
								coerceValue: ({ value: nextValue }) =>
									coerceParamValue({
										param,
										value: nextValue,
									}),
							}),
						},
					},
				],
			});
			return;
		}

		editor.timeline.previewElements({
			updates: [
				{
					trackId,
					elementId,
					updates: buildBaseUpdates({ value }),
				},
			],
		});
	};

	const toggleKeyframe = () => {
		if (!isPlayheadWithinElementRange) {
			return;
		}

		if (keyframeIdAtTime) {
			editor.timeline.removeKeyframes({
				keyframes: [
					{
						trackId,
						elementId,
						propertyPath: resolvedPropertyPath,
						keyframeId: keyframeIdAtTime,
					},
				],
			});
			return;
		}

		editor.timeline.upsertKeyframes({
			keyframes: [
				{
					trackId,
					elementId,
					propertyPath: resolvedPropertyPath,
					time: localTime,
					// The formula comes on top, so its result must not go in as well.
					value: ownValue ?? resolvedValue,
				},
			],
		});
	};

	return {
		hasAnimatedKeyframes,
		isKeyframedAtTime,
		keyframeIdAtTime,
		onPreview: previewValue,
		onCommit: () => editor.timeline.commitPreview(),
		toggleKeyframe: Object.assign(toggleKeyframe, {
			formula: {
				trackId,
				elementId,
				propertyPath: resolvedPropertyPath,
				localTime,
				expression,
				ownValue,
				keyframeCount: isLeafChannelData(channel) ? channel.keys.length : 0,
			},
		}),
	};
}

/** The setting without its formula, also while it is being dragged. */
function useOwnValue({
	isNeeded,
	trackId,
	elementId,
	propertyPath,
	localTime,
}: {
	isNeeded: boolean;
	trackId: string;
	elementId: string;
	propertyPath: AnimationPath;
	localTime: MediaTime;
}): ParamValue | null {
	const element = useEditor((editor) => {
		const tracks = isNeeded ? editor.timeline.getPreviewTracks() : null;
		const track = tracks && findTrackInSceneTracks({ tracks, trackId });
		return track?.elements.find(({ id }) => id === elementId) ?? null;
	});
	const baseValue =
		element && resolveAnimationTarget({ element, path: propertyPath })?.getBaseValue();
	if (!element || baseValue === null || baseValue === undefined) return null;
	return resolveValueBeforeExpression({
		animations: element.animations,
		propertyPath,
		localTime,
		fallbackValue: baseValue,
	});
}
