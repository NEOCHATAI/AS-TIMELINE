import { TICKS_PER_SECOND } from "@/wasm";
import { resolveTransitions, transitionTail } from "@/transitions/resolve";
import { getElementLocalTime } from "@/animation";
import { isStill } from "@/editing/freeze";
import { resolveEffectParamsAtTime } from "@/animation/effect-param-channel";
import { resolveGraphicParamsAtTime } from "@/animation/graphic-param-channel";
import {
	buildGaussianBlurPasses,
	INTENSITY_TO_SIGMA_DIVISOR,
	intensityToSigma,
} from "@/effects/definitions/blur";
import { effectsRegistry, resolveEffectPasses } from "@/effects";
import { frameRateToFloat } from "@/fps/utils";
import type { Effect, EffectPass } from "@/effects/types";
import { footageLength, getSourceTimeAtClipTime, toFileTime } from "@/retime";
import {
	DEFAULT_GRAPHIC_SOURCE_SIZE,
	getGraphicDefinition,
	prepareGraphicParams,
	resolveGraphicElementParamsAtTime,
} from "@/graphics";
import { carry, growthOf, turnOf } from "@/compositing/pose";
import type { FilmedMoment } from "@/masks/follow-path";
import { cutsClip, masksAt, masksOfEffect } from "@/masks/resolve";
import type { Mask } from "@/masks/types";
import { applyMotion } from "@/motion/apply";
import {
	hasMotion,
	resolveMotion,
	settleRoll,
} from "@/motion/resolve-motion";
import { packsReady } from "@/packs/catalog";
import { prepareFont } from "@/text/font-loading";
import { resolveTextScene } from "@/text/scene";
import {
	buildTextBackgroundFromElement,
	getTextMeasurementContext,
	measureTextElement,
} from "@/text/measure-element";
import { resolveColorAtTime, resolveOpacityAtTime } from "@/animation/values";
import type { Transform } from "@/rendering";
import { resolveTransformAtTime } from "@/rendering/animation-values";
import { CAMERA_TYPE } from "@/space/camera-effect";
import { cameraSettings } from "@/space/camera-layer";
import { resolveClipSpace } from "@/space/clip-space";
import { videoCache } from "@/services/video-cache/service";
import type { CanvasRenderer } from "./canvas-renderer";
import type { PlacedEffect } from "./fx/limited-effects";
import { nestedCanvas } from "./nested/nested-picture";
import { type ClipFootage, type ClipPicture, clipPicture } from "./picture/clip-picture";
import type { Matrix } from "@/text/animation/matrix";
import type { AnyBaseNode } from "./nodes/base-node";
import {
	BlurBackgroundNode,
	type BackdropSource,
	type ResolvedBlurBackgroundNodeState,
} from "./nodes/blur-background-node";
import {
	EffectLayerNode,
	type ResolvedEffectLayerNodeState,
} from "./nodes/effect-layer-node";
import {
	GraphicNode,
	type ResolvedGraphicNodeState,
} from "./nodes/graphic-node";
import { ImageNode, loadImageSource } from "./nodes/image-node";
import { StickerNode, loadStickerSource } from "./nodes/sticker-node";
import { TextNode, type ResolvedTextNodeState } from "./nodes/text-node";
import { VideoNode } from "./nodes/video-node";
import type {
	ResolvedVisualNodeState,
	ResolvedVisualSourceNodeState,
	VisualNodeParams,
} from "./nodes/visual-node";

type ResolveContext = {
	renderer: CanvasRenderer;
	time: number;
	/** How much of this timeline goes by in one frame of the video. */
	frame: number;
	/** Tells clips that share a file apart from one clip asking again. */
	pass: number;
};

export async function resolveRenderTree({
	node,
	renderer,
	time,
}: {
	node: AnyBaseNode;
	renderer: CanvasRenderer;
	time: number;
}): Promise<void> {
	await packsReady();
	await resolveNode({
		node,
		context: {
			renderer,
			time,
			frame: TICKS_PER_SECOND / frameRateToFloat(renderer.fps),
			pass: videoCache.startPass(),
		},
	});
}

async function resolveNode({
	node,
	context,
}: {
	node: AnyBaseNode;
	context: ResolveContext;
}): Promise<void> {
	if (node instanceof VideoNode) {
		node.resolved = await resolveVideoNode({ node, context });
	} else if (node instanceof ImageNode) {
		node.resolved = await resolveImageNode({ node, context });
	} else if (node instanceof StickerNode) {
		node.resolved = await resolveStickerNode({ node, context });
	} else if (node instanceof GraphicNode) {
		const { definitionId, params } = node.params;
		await getGraphicDefinition({ definitionId }).load?.({ params });
		node.resolved = resolveGraphicNode({ node, context });
	} else if (node instanceof TextNode) {
		const { fontFamily, fontWeight, fontStyle } = node.params.params;
		await prepareFont({
			family: String(fontFamily ?? ""),
			weight: String(fontWeight ?? "normal"),
			style: String(fontStyle ?? "normal"),
		});
		node.resolved = resolveTextNode({ node, context });
	} else if (node instanceof BlurBackgroundNode) {
		node.resolved = await resolveBlurBackgroundNode({ node, context });
	} else if (node instanceof EffectLayerNode) {
		node.resolved = resolveEffectLayerNode({ node, context });
	}

	await Promise.all(
		node.children.map((child) => resolveNode({ node: child, context })),
	);
}

/** Splits a clip's effects into engine passes and GPU shader effects. */
function resolveEffectPassGroups({
	effects,
	animations,
	localTime,
	width,
	height,
	masks = [],
}: {
	effects: Effect[] | undefined;
	animations: VisualNodeParams["animations"];
	localTime: number;
	width: number;
	height: number;
	masks?: readonly Mask[];
}): { effectPasses: EffectPass[][]; gpuEffects: PlacedEffect[] } {
	const effectPasses: EffectPass[][] = [];
	const gpuEffects: PlacedEffect[] = [];
	for (const effect of effects ?? []) {
		if (!effect.enabled) continue;
		const resolvedParams = resolveEffectParamsAtTime({
			effectId: effect.id,
			params: effect.params,
			animations,
			localTime,
		});
		const definition = effectsRegistry.get(effect.type);
		const within = masksOfEffect({ masks, effectId: effect.id });
		const time = localTime / TICKS_PER_SECOND;
		if (definition.renderer.gpu) {
			gpuEffects.push({ type: effect.type, params: resolvedParams, time, ...(within && { within }) });
			continue;
		}
		if (within && effect.type === "blur") {
			// The engine blurs whole layers only. This one looks the same and can be kept inside a mask.
			const radius = (2 * Number(resolvedParams.intensity)) / INTENSITY_TO_SIGMA_DIVISOR;
			gpuEffects.push({ type: "blur-smooth", params: { radius }, time, within });
			continue;
		}
		const passes = resolveEffectPasses({
			definition,
			effectParams: resolvedParams,
			width,
			height,
		});
		if (passes.length > 0) effectPasses.push(passes);
	}
	return { effectPasses, gpuEffects };
}

/** Clip-relative time, or null when the clip isn't on screen. */
function visibleClipTime({
	params,
	start,
	time,
}: {
	params: Pick<VisualNodeParams, "duration" | "transitions">;
	start: number;
	time: number;
}): number | null {
	const clipTime = time - start;
	const end = params.duration + transitionTail(params.transitions);
	return clipTime < 0 || clipTime >= end ? null : clipTime;
}

/**
 * Where in the source to read. Past the clip's end (while the next one
 * transitions in) it keeps playing into the trimmed footage, then holds.
 */
function sourceTimeFor({
	params,
	clipTime,
}: {
	params: Pick<VisualNodeParams, "duration" | "trimStart" | "trimEnd" | "retime">;
	clipTime: number;
}): number {
	const { retime } = params;
	const played = params.trimStart + (isStill(retime) ? 0 : getSourceTimeAtClipTime({ clipTime, retime }));
	const lastFrame = footageLength(params) - TICKS_PER_SECOND / 30;
	return Math.min(played, Math.max(params.trimStart, lastFrame));
}

/** Moves a clip along with the one it hangs on. */
const carried = <T extends { transform: Transform }>({ state, by }: { state: T; by: Matrix | null }): T =>
	by ? { ...state, transform: carry({ by, pose: state.transform }) } : state;

function resolveVisualState({
	params,
	context,
	sourceWidth,
	sourceHeight,
	growth,
	filmed = null,
}: {
	params: VisualNodeParams;
	context: ResolveContext;
	sourceWidth: number;
	sourceHeight: number;
	/** How much larger the clip gets by what it hangs on. */
	growth: number;
	/** The footage it shows, for masks that move with something in it. */
	filmed?: FilmedMoment | null;
}): ResolvedVisualNodeState | null {
	if (
		visibleClipTime({ params, start: params.timeOffset, time: context.time }) ===
		null
	) {
		return null;
	}

	const localTime = getElementLocalTime({
		timelineTime: context.time,
		elementStartTime: params.timeOffset,
		elementDuration: params.duration,
	});
	const transform = resolveTransformAtTime({
		baseTransform: params.transform,
		animations: params.animations,
		localTime,
	});
	const opacity = resolveOpacityAtTime({
		baseOpacity: params.opacity,
		animations: params.animations,
		localTime,
	});
	const containScale =
		growth *
		Math.min(
			context.renderer.width / sourceWidth,
			context.renderer.height / sourceHeight,
		);
	const effectWidth = Math.round(
		Math.abs(sourceWidth * containScale * transform.scaleX),
	);
	const effectHeight = Math.round(
		Math.abs(sourceHeight * containScale * transform.scaleY),
	);
	const masks = masksAt({ masks: params.masks, moment: filmed });

	return {
		localTime,
		transform,
		space: resolveClipSpace({ params: params.params, animations: params.animations, localTime }),
		shutter: params.shutter?.(context),
		opacity,
		masks: masks.filter(cutsClip),
		...resolveEffectPassGroups({
			effects: params.effects,
			animations: params.animations,
			localTime,
			width: effectWidth,
			height: effectHeight,
			masks,
		}),
		transition: resolveTransitions({
			transitions: params.transitions,
			clipStart: params.timeOffset,
			time: context.time,
		}),
	};
}

/** Adds the clip's motion presets, which need the size of the picture being placed. */
function resolveMovingState({
	params,
	context,
	sourceWidth,
	sourceHeight,
	filmed,
}: Omit<Parameters<typeof resolveVisualState>[0], "growth">): ResolvedVisualNodeState | null {
	const by = params.carriedBy?.(context.time) ?? null;
	const state = resolveVisualState({ params, context, sourceWidth, sourceHeight, growth: by ? growthOf(by) : 1, filmed });
	return (
		state &&
		carried({
			by,
			state: applyMotion({
				state,
				params: params.params,
				localTime: context.time - params.timeOffset,
				duration: params.duration,
				canvas: context.renderer,
				source: { width: sourceWidth, height: sourceHeight },
			}),
		})
	);
}

/** What a video clip shows: a frame of its file, or the timeline inside it at that moment. */
async function videoPicture({
	params,
	clipTime,
	context,
}: {
	params: ClipFootage & { nested?: AnyBaseNode; duration: number };
	clipTime: number;
	context: ResolveContext;
}): Promise<ClipPicture | null> {
	const playedAt = (time: number) => sourceTimeFor({ params, clipTime: Math.max(0, time) });
	const played = playedAt(clipTime);
	const { nested, owner, isPreview } = params;
	if (!nested) return clipPicture({ clip: params, played, pass: context.pass });
	const { renderer, pass } = context;
	const time = Math.max(0, Math.round(toFileTime({ footage: params, played })));
	// Sped up, more of what is inside goes by while the shutter is open.
	const frame = Math.max(played - playedAt(clipTime - context.frame), playedAt(clipTime + context.frame) - played);
	await resolveNode({ node: nested, context: { renderer, pass, time, frame } });
	const { width, height } = renderer;
	const source = nestedCanvas({ owner: `${isPreview ? "preview" : "export"}:${owner}`, pass, width, height });
	return { source, version: 0, width, height };
}

async function resolveVideoNode({
	node,
	context,
}: {
	node: VideoNode;
	context: ResolveContext;
}): Promise<ResolvedVisualSourceNodeState | null> {
	const clipTime = visibleClipTime({
		params: node.params,
		start: node.params.timeOffset,
		time: context.time,
	});
	if (clipTime === null) {
		return null;
	}

	const picture = await videoPicture({ params: node.params, clipTime, context });
	if (!picture) {
		return null;
	}

	const { source, version, width, height, shownAt } = picture;
	const { mediaId, stabilizer } = node.params;
	const visualState = resolveMovingState({
		params: node.params,
		context,
		sourceWidth: width,
		sourceHeight: height,
		filmed: shownAt === undefined ? null : { mediaId, stabilizer, fileSeconds: shownAt, picture: { width, height } },
	});
	if (!visualState) {
		return null;
	}

	return {
		...visualState,
		source,
		sourceVersion: version,
		sourceWidth: width,
		sourceHeight: height,
	};
}

async function resolveImageNode({
	node,
	context,
}: {
	node: ImageNode;
	context: ResolveContext;
}): Promise<ResolvedVisualSourceNodeState | null> {
	const source = await loadImageSource({
		url: node.params.url,
		maxSourceSize: node.params.maxSourceSize,
	});
	const visualState = resolveMovingState({
		params: node.params,
		context,
		sourceWidth: source.width,
		sourceHeight: source.height,
	});
	if (!visualState) {
		return null;
	}

	return {
		...visualState,
		source: source.source,
		sourceWidth: source.width,
		sourceHeight: source.height,
	};
}

async function resolveStickerNode({
	node,
	context,
}: {
	node: StickerNode;
	context: ResolveContext;
}): Promise<ResolvedVisualSourceNodeState | null> {
	const source = await loadStickerSource({ stickerId: node.params.stickerId });
	const sourceWidth = node.params.intrinsicWidth ?? source.width;
	const sourceHeight = node.params.intrinsicHeight ?? source.height;
	const visualState = resolveMovingState({
		params: node.params,
		context,
		sourceWidth,
		sourceHeight,
	});
	if (!visualState) {
		return null;
	}

	return {
		...visualState,
		source: source.source,
		sourceWidth,
		sourceHeight,
	};
}

function resolveGraphicNode({
	node,
	context,
}: {
	node: GraphicNode;
	context: ResolveContext;
}): ResolvedGraphicNodeState | null {
	const by = node.params.carriedBy?.(context.time) ?? null;
	const growth = by ? growthOf(by) : 1;
	const visualState = resolveVisualState({
		params: node.params,
		context,
		sourceWidth: DEFAULT_GRAPHIC_SOURCE_SIZE,
		sourceHeight: DEFAULT_GRAPHIC_SOURCE_SIZE,
		growth,
	});
	if (!visualState) {
		return null;
	}

	const { params, duration } = node.params;
	const localTime = context.time - node.params.timeOffset;
	const moved = carried({
		by,
		state: applyMotion({
			state: visualState,
			params,
			localTime,
			duration,
			canvas: context.renderer,
			source: {
				width: DEFAULT_GRAPHIC_SOURCE_SIZE,
				height: DEFAULT_GRAPHIC_SOURCE_SIZE,
			},
		}),
	});
	return {
		...moved,
		resolvedParams: prepareGraphicParams({
			definitionId: node.params.definitionId,
			params: resolveGraphicElementParamsAtTime({
				element: node.params,
				localTime: visualState.localTime,
			}),
			transform: moved.transform,
			motionScale:
				growth *
				(hasMotion({ params })
					? resolveMotion({ params, localTime, duration }).scale
					: 1),
			canvas: context.renderer,
			seconds: (localTime + node.params.trimStart) / TICKS_PER_SECOND,
			duration: duration / TICKS_PER_SECOND,
		}),
	};
}

function resolveTextNode({
	node,
	context,
}: {
	node: TextNode;
	context: ResolveContext;
}): ResolvedTextNodeState | null {
	if (
		visibleClipTime({
			params: node.params,
			start: node.params.startTime,
			time: context.time,
		}) === null
	) {
		return null;
	}

	const localTime = getElementLocalTime({
		timelineTime: context.time,
		elementStartTime: node.params.startTime,
		elementDuration: node.params.duration,
	});
	const background = buildTextBackgroundFromElement({ element: node.params });
	const measurementContext = getTextMeasurementContext();
	const measuredText = measureTextElement({
		element: node.params,
		canvasHeight: node.params.canvasHeight,
		localTime,
		ctx: measurementContext,
	});
	const { params, animations, duration, trimStart } = node.params;
	const motion = hasMotion({ params })
		? resolveMotion({ params, localTime, duration })
		: null;
	const placed = settleRoll({
		transform: resolveTransformAtTime({
			baseTransform: node.params.transform,
			animations: node.params.animations,
			localTime,
		}),
		motion,
		canvas: context.renderer,
		size: measuredText.visualRect,
	});
	const by = node.params.carriedBy?.(context.time) ?? null;

	return {
		transform: carried({ by, state: placed }).transform,
		motionSpace: by ? { turn: turnOf(by), growth: growthOf(by) } : undefined,
		space: resolveClipSpace({ params, animations, localTime }),
		shutter: node.params.shutter?.(context),
		opacity: resolveOpacityAtTime({
			baseOpacity: node.params.opacity,
			animations: node.params.animations,
			localTime,
		}),
		textColor: resolveColorAtTime({
			baseColor:
				typeof node.params.params.color === "string"
					? node.params.params.color
					: "#ffffff",
			animations: node.params.animations,
			propertyPath: "color",
			localTime,
		}),
		backgroundColor: resolveColorAtTime({
			baseColor: background.color,
			animations: node.params.animations,
			propertyPath: "background.color",
			localTime,
		}),
		...resolveEffectPassGroups({
			effects: node.params.effects,
			animations: node.params.animations,
			localTime,
			width: context.renderer.width,
			height: context.renderer.height,
		}),
		transition: resolveTransitions({
			transitions: node.params.transitions,
			clipStart: node.params.startTime,
			time: context.time,
		}),
		measuredText,
		scene: resolveTextScene({
			ctx: measurementContext,
			layout: measuredText,
			params,
			animations,
			localTime,
			duration,
			trimStart,
		}),
		motion: placed.motion,
	};
}

async function resolveBlurBackgroundNode({
	node,
	context,
}: {
	node: BlurBackgroundNode;
	context: ResolveContext;
}): Promise<ResolvedBlurBackgroundNodeState | null> {
	const clipTime = context.time - node.params.timeOffset;
	if (clipTime < 0 || clipTime >= node.params.duration) {
		return null;
	}

	const backdropSource = await resolveBackdropSource({ node, clipTime, context });
	if (!backdropSource) {
		return null;
	}

	return {
		backdropSource,
		passes: buildGaussianBlurPasses({
			sigmaX: intensityToSigma({
				intensity: node.params.blurIntensity,
				resolution: context.renderer.width,
				reference: 1920,
			}),
			sigmaY: intensityToSigma({
				intensity: node.params.blurIntensity,
				resolution: context.renderer.height,
				reference: 1080,
			}),
		}),
	};
}

async function resolveBackdropSource({
	node,
	clipTime,
	context,
}: {
	node: BlurBackgroundNode;
	clipTime: number;
	context: ResolveContext;
}): Promise<BackdropSource | null> {
	if (node.params.mediaType === "video") {
		return videoPicture({
			params: node.params,
			clipTime,
			context,
		});
	}

	const source = await loadImageSource({ url: node.params.url });
	return {
		source: source.source,
		width: source.width,
		height: source.height,
	};
}

function resolveEffectLayerNode({
	node,
	context,
}: {
	node: EffectLayerNode;
	context: ResolveContext;
}): ResolvedEffectLayerNodeState | null {
	const time = context.time;
	if (
		time < node.params.timeOffset - 1e-6 ||
		time >= node.params.timeOffset + node.params.duration + 1e-6
	) {
		return null;
	}

	const definition = effectsRegistry.get(node.params.effectType);
	const effectParams = resolveGraphicParamsAtTime({
		params: node.params.effectParams,
		definitions: definition.params,
		animations: node.params.animations,
		localTime: time - node.params.timeOffset,
	});
	if (node.params.effectType === CAMERA_TYPE) {
		return { passes: [], gpuEffects: [], camera: cameraSettings(effectParams) };
	}
	if (definition.renderer.gpu) {
		return {
			passes: [],
			gpuEffects: [
				{
					type: node.params.effectType,
					params: effectParams,
					time: Math.max(0, time - node.params.timeOffset) / TICKS_PER_SECOND,
				},
			],
		};
	}
	const passes = resolveEffectPasses({
		definition,
		effectParams,
		width: context.renderer.width,
		height: context.renderer.height,
	});
	if (passes.length === 0) {
		return null;
	}

	return {
		passes,
		gpuEffects: [],
	};
}
