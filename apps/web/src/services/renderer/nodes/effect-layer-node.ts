import type { EffectPass, GpuEffectInstance } from "@/effects/types";
import type { ElementAnimations } from "@/animation/types";
import type { ParamValues } from "@/params";
import type { CameraSettings } from "@/space/camera";
import { BaseNode } from "./base-node";

export type EffectLayerNodeParams = {
	effectType: string;
	effectParams: ParamValues;
	animations?: ElementAnimations;
	timeOffset: number;
	duration: number;
};

export type ResolvedEffectLayerNodeState = {
	passes: EffectPass[];
	gpuEffects: GpuEffectInstance[];
	/** Set when the layer is a camera, which draws nothing itself. */
	camera?: CameraSettings;
};

export class EffectLayerNode extends BaseNode<
	EffectLayerNodeParams,
	ResolvedEffectLayerNodeState
> {}
