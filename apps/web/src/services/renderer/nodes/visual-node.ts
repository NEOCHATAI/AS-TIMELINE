import { BaseNode } from "./base-node";
import type { Effect, EffectPass } from "@/effects/types";
import type { NodeTransitions } from "@/transitions/types";
import type { ActiveTransition } from "@/transitions/resolve";
import type { Mask } from "@/masks/types";
import type { BlendMode, Transform } from "@/rendering";
import type { ParamValues } from "@/params";
import type { OpenShutter, Shutter } from "@/compositing/motion-blur";
import type { CarriedBy } from "@/compositing/rig";
import type { ClipSpace } from "@/space/camera";
import type { RetimeConfig, VisualElement } from "@/timeline";
import type { PlacedEffect } from "../fx/limited-effects";

export interface VisualNodeParams {
	duration: number;
	timeOffset: number;
	trimStart: number;
	trimEnd: number;
	retime?: RetimeConfig;
	transform: Transform;
	/** The clip's own settings; its motion presets are read from here. */
	params?: ParamValues;
	animations?: VisualElement["animations"];
	opacity: number;
	blendMode?: BlendMode;
	effects?: Effect[];
	masks?: Mask[];
	transitions?: NodeTransitions;
	/** Set for a clip that moves with another one. */
	carriedBy?: CarriedBy;
	/** Set for a clip with motion blur. */
	shutter?: OpenShutter;
}

export interface ResolvedVisualNodeState {
	localTime: number;
	transform: Transform;
	/** Set for a clip that stands in space. */
	space?: ClipSpace | null;
	shutter?: Shutter;
	opacity: number;
	effectPasses: EffectPass[][];
	gpuEffects: PlacedEffect[];
	/** The masks that cut the clip, as they lie at this moment. */
	masks: readonly Mask[];
	transition?: ActiveTransition;
}

export interface ResolvedVisualSourceNodeState extends ResolvedVisualNodeState {
	source: CanvasImageSource;
	/**
	 * Changes when the picture in `source` does. Video frames take turns in a few
	 * canvases, so the canvas alone does not say what is in it.
	 */
	sourceVersion?: number;
	sourceWidth: number;
	sourceHeight: number;
}

export abstract class VisualNode<
	Params extends VisualNodeParams = VisualNodeParams,
	Resolved extends ResolvedVisualNodeState = ResolvedVisualNodeState,
> extends BaseNode<Params, Resolved> {}
