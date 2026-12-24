import type { PackItem } from "@/packs/types";
import type { ParamDefinition, ParamValues } from "@/params";

export interface Effect {
	id: string;
	type: string;
	params: ParamValues;
	enabled: boolean;
}

export type EffectUniformValue = number | number[];

export interface EffectPass {
	shader: string;
	uniforms: Record<string, EffectUniformValue>;
}

export interface EffectPassTemplate {
	shader: string;
	uniforms(params: {
		effectParams: ParamValues;
		width: number;
		height: number;
	}): Record<string, EffectUniformValue>;
}

/** 256 entries each of red, green and blue, 0..1: a tone curve. */
export interface CurveTexture {
	/** Same key, same data: lets the renderer keep the texture. */
	key: string;
	/** 256 x RGBA floats. */
	data: Float32Array;
}

/** A colour lookup cube: size x size x size entries, red varying fastest. */
export interface LutTexture {
	key: string;
	size: number;
	/** size^3 x RGBA floats. */
	data: Float32Array;
}

/** A shader run by services/renderer/fx instead of the compositor engine. */
export interface GpuEffectConfig {
	shader: string;
	/** Up to 24 numbers, read in the shader as P(0), P(1), ... */
	uniforms(effectParams: ParamValues): number[];
	/** Times the shader runs (u_pass counts up). Each pass reads the one before. */
	passes?: number;
	curve?(effectParams: ParamValues): CurveTexture | null;
	lut?(effectParams: ParamValues): LutTexture | null;
	/** An imported or library shader, which brings its own passes and uniforms. */
	pack?: PackItem;
}

/** One GPU effect to run for one frame. `time` is seconds into the clip. */
export interface GpuEffectInstance {
	type: string;
	params: ParamValues;
	time: number;
	/** Runs this shader instead of looking `type` up, to try it before installing. */
	trial?: PackItem;
}

export interface EffectRendererConfig {
	gpu?: GpuEffectConfig;
	passes: EffectPassTemplate[];
	buildPasses?: (params: {
		effectParams: ParamValues;
		width: number;
		height: number;
	}) => EffectPass[];
}

export interface EffectDefinition {
	type: string;
	name: string;
	keywords: string[];
	params: ParamDefinition[];
	renderer: EffectRendererConfig;
	/** Group in the effects gallery. */
	category?: string;
	/** What the gallery thumbnail and the tests show, for effects whose defaults do nothing. */
	sample?: ParamValues;
	/** True when the default settings leave the picture unchanged. */
	neutral?: boolean;
	/** Set on library and imported effects: who made it and where it came from. */
	pack?: PackItem;
	/** Only makes sense as a layer of its own, never on a clip. */
	layerOnly?: boolean;
	/** Stands in for an effect that isn't installed. */
	missing?: boolean;
}
