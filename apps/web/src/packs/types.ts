// What an imported or built-in library item looks like once it has been read.
// Plain JSON, so the same shape is shipped in public/library, kept in
// IndexedDB and handed to the renderer.

import type { ParamDefinition, ParamValues } from "@/params";

export type PackFormat = "isf" | "gl-transition" | "dctl" | "lut";
export type PackKind = "effect" | "transition";

type Component = number | { param: string };

/** One GLSL uniform and which settings its numbers come from. */
export interface PackUniform {
	name: string;
	type: "float" | "int" | "bool" | "vec2" | "vec3" | "vec4" | "ivec2" | "ivec3" | "ivec4";
	/**
	 * A setting per component, or a fixed number. A colour setting fills three
	 * components (`color`), and four when the uniform has an alpha.
	 */
	from: { kind: "components"; values: Component[] } | { kind: "color"; param: string; alpha: number };
}

/** One run of the shader. Without a target it draws the result. */
export interface PackPass {
	target?: string;
	/** ISF size expressions, using $WIDTH, $HEIGHT and the item's settings. */
	width?: string;
	height?: string;
	float?: boolean;
}

export interface PackShader {
	/** GLSL ES 3.00 without the shared header (see services/renderer/fx/pack-shader-source.ts). */
	fragment: string;
	vertex?: string;
	uniforms: PackUniform[];
	passes?: PackPass[];
	/** The shader ignores transparency, so the picture's own is put back. */
	keepAlpha?: boolean;
	/** Draws without looking at the picture. */
	generator?: boolean;
}

export interface PackItem {
	version: 1;
	/** Key in the registry and in projects. */
	type: string;
	kind: PackKind;
	format: PackFormat;
	name: string;
	category: string;
	keywords: string[];
	description?: string;
	author?: string;
	licence?: string;
	/** The pack or file it came from. */
	source: string;
	params: ParamDefinition[];
	shader?: PackShader;
	/** An encoded cube (effects/color/cube-lut.ts). */
	lut?: string;
	/** Settings for thumbnails and tests, when the defaults show nothing. */
	sample?: ParamValues;
	/** The most telling moment of a transition, 0..1. */
	preview?: number;
	/** A small square picture (data URL), made when the item was imported. */
	thumbnail?: string;
}

/** Thrown when a file can't be used; the message is shown to the person. */
export class PackError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "PackError";
	}
}
