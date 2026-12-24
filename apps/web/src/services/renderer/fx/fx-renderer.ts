// Runs AS: TIMELINE's effect shaders on the GPU (WebGL2). The prebuilt engine
// only ships a blur shader, so every other effect is applied here to a layer
// before the engine composites it. Preview and export share this code.
//
// Imported and library shaders (packs/) run here too, as do transitions that
// need both pictures at once.
//
// Between passes the picture is kept in half-float buffers when the GPU has
// them, so a chain of grading effects keeps its highlights and doesn't band.

import { effectsRegistry } from "@/effects/registry";
import type {
	CurveTexture,
	GpuEffectInstance,
	LutTexture,
} from "@/effects/types";
import { sizeOf } from "@/packs/size-expression";
import { GENERATOR_BLENDS, uniformValues } from "@/packs/settings";
import type { PackItem, PackShader, PackUniform } from "@/packs/types";
import type { ParamValues } from "@/params";
import { PACK_FPS, packFragmentSource, packTargets, packVertexSource } from "./pack-shader-source";
import {
	fragmentSource,
	MAX_PARAMS,
	UNIFORM_NAMES,
	VERTEX_SHADER,
} from "./shader-source";

interface Program {
	program: WebGLProgram;
	uniforms: Record<string, WebGLUniformLocation | null>;
}

interface Target {
	texture: WebGLTexture;
	framebuffer: WebGLFramebuffer;
}

interface PlannedPass {
	kind: "pass";
	program: Program;
	values: Float32Array;
	time: number;
	pass: number;
	/** First pass of its effect: the picture it reads is the effect's original. */
	first: boolean;
	curve: WebGLTexture | null;
	lut: WebGLTexture | null;
}

interface PlannedPack {
	kind: "pack";
	program: Program;
	item: PackItem;
	shader: PackShader;
	params: ParamValues;
	time: number;
}

interface PooledTarget extends Target {
	width: number;
	height: number;
	float: boolean;
}

/** One of the two pictures of a transition; null where there is no clip. */
export interface TransitionPicture {
	/** Same key, same picture: it isn't drawn or uploaded again. */
	key: string;
	/** The clip over black. */
	black(): TexImageSource;
	/** The clip over white, or null when nothing in it is see-through. */
	white: (() => TexImageSource) | null;
}

/** An effect may run up to three passes; the fourth buffer keeps its original safe. */
const TARGET_COUNT = 4;
const MAX_CACHED_TEXTURES = 16;
const MAX_PICTURES = 5;
const MAX_POOLED = 8;
/** A shader that keeps taking the GPU down is switched off after this many times. */
const MAX_STRIKES = 2;

class FxRenderer {
	private canvas: OffscreenCanvas | null = null;
	private gl: WebGL2RenderingContext | null = null;
	private programs = new Map<string, Program | null>();
	private source: WebGLTexture | null = null;
	private targets: Target[] = [];
	private targetSize = "";
	private halfFloat = false;
	private curves = new Map<string, WebGLTexture>();
	private luts = new Map<string, WebGLTexture>();
	private identityCurve: WebGLTexture | null = null;
	private identityLut: WebGLTexture | null = null;
	private pool: PooledTarget[] = [];
	private pictures = new Map<string, WebGLTexture>();
	private flat: { black: WebGLTexture; white: WebGLTexture } | null = null;
	private quad: WebGLBuffer | null = null;
	private triangle: WebGLBuffer | null = null;
	private pending = new Map<string, { program: WebGLProgram; fragment: WebGLShader; vertex: WebGLShader }>();
	private parallel: { COMPLETION_STATUS_KHR: number } | null = null;
	private lastUsed = new Set<string>();
	private strikes = new Map<string, number>();

	/**
	 * Returns the processed picture. The canvas is reused, so draw it somewhere
	 * before calling again. Falls back to the input if the GPU is unavailable.
	 */
	apply({
		source,
		width,
		height,
		effects,
	}: {
		source: CanvasImageSource;
		width: number;
		height: number;
		effects: GpuEffectInstance[];
	}): CanvasImageSource {
		const w = Math.max(1, Math.round(width));
		const h = Math.max(1, Math.round(height));
		const gl = this.ensureContext();
		if (!gl || !this.canvas) return source;

		// Uploads bind textures on whatever unit is active, so they all happen
		// before the pass loop sets its own bindings.
		const passes = this.plan(effects, gl);
		if (passes.length === 0) return source;

		if (this.canvas.width !== w || this.canvas.height !== h) {
			this.canvas.width = w;
			this.canvas.height = h;
		}
		gl.viewport(0, 0, w, h);

		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, this.source);
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGBA,
			gl.RGBA,
			gl.UNSIGNED_BYTE,
			source as TexImageSource,
		);
		// 3D uploads (the colour cubes) are refused while either of these is on.
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

		let input = this.source as WebGLTexture;
		let original = input;
		for (const [index, pass] of passes.entries()) {
			const isLast = index === passes.length - 1;
			const target = isLast ? null : this.getTarget({ index: index % TARGET_COUNT, w, h });
			if (pass.kind === "pack") {
				this.runPack({ gl, pass, input, output: target?.framebuffer ?? null, w, h, isLast });
				if (target) input = target.texture;
				continue;
			}
			if (pass.first) original = input;

			gl.bindFramebuffer(gl.FRAMEBUFFER, target?.framebuffer ?? null);
			gl.useProgram(pass.program.program);
			this.bind(gl, 0, gl.TEXTURE_2D, input);
			this.bind(gl, 1, gl.TEXTURE_2D, pass.curve ?? this.identityCurve);
			this.bind(gl, 2, gl.TEXTURE_3D, pass.lut ?? this.identityLut);
			this.bind(gl, 3, gl.TEXTURE_2D, original);

			const { uniforms } = pass.program;
			gl.uniform1i(uniforms.u_image, 0);
			gl.uniform1i(uniforms.u_curve, 1);
			gl.uniform1i(uniforms.u_lut, 2);
			gl.uniform1i(uniforms.u_original, 3);
			gl.uniform2f(uniforms.u_resolution, w, h);
			gl.uniform1f(uniforms.u_time, pass.time);
			gl.uniform4fv(uniforms.u_p, pass.values);
			gl.uniform1i(uniforms.u_pass, pass.pass);
			gl.uniform1f(uniforms.u_final, isLast ? 1 : 0);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			if (target) input = target.texture;
		}
		return this.canvas;
	}

	/**
	 * Draws a transition that needs both pictures. Like `apply`, the canvas is
	 * reused. Returns null when the shader can't run, so the caller can cut.
	 */
	transition({
		item,
		params,
		progress,
		time,
		width,
		height,
		from,
		to,
	}: {
		item: PackItem;
		params: ParamValues;
		progress: number;
		time: number;
		width: number;
		height: number;
		from: TransitionPicture | null;
		to: TransitionPicture | null;
	}): OffscreenCanvas | null {
		const w = Math.max(1, Math.round(width));
		const h = Math.max(1, Math.round(height));
		const gl = this.ensureContext();
		if (!gl || !this.canvas || !item.shader) return null;
		const program = this.getPackProgram(item);
		if (!program || !this.flat) return null;

		// Reading the pictures may draw with this canvas, so they come first.
		const flat = this.flat;
		const load = (picture: TransitionPicture | null) =>
			picture
				? {
						black: this.pictureTexture(gl, `${picture.key}:black`, picture.black),
						white: picture.white ? this.pictureTexture(gl, `${picture.key}:white`, picture.white) : null,
					}
				: flat;
		const [a, b] = [load(from), load(to)];
		if (this.canvas.width !== w || this.canvas.height !== h) {
			this.canvas.width = w;
			this.canvas.height = h;
		}
		this.lastUsed.add(item.type);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.viewport(0, 0, w, h);
		gl.useProgram(program.program);
		const { uniforms } = program;
		const textures = { fromBlack: a.black, fromWhite: a.white ?? a.black, toBlack: b.black, toWhite: b.white ?? b.black };
		for (const [unit, [name, texture]] of Object.entries(textures).entries()) {
			this.bind(gl, unit, gl.TEXTURE_2D, texture);
			gl.uniform1i(uniforms[`pk_${name}`], unit);
		}
		gl.uniform1f(uniforms.progress, Math.min(1, Math.max(0, progress)));
		gl.uniform1f(uniforms.ratio, w / h);
		gl.uniform1f(uniforms.pk_seeThrough, a.white || b.white ? 1 : 0);
		this.setClock(gl, program, time, w, h, 0);
		this.setPackUniforms(gl, program, item, params);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		return this.canvas;
	}

	/** Compiles the shader if needed; false when it can't be used. */
	canRun(item: PackItem): boolean {
		return this.ensureContext() !== null && this.getPackProgram(item) !== null;
	}

	/** Starts compiling a shader in the background, ready for when it's needed. */
	prepare(item: PackItem): void {
		const gl = item.shader ? this.ensureContext() : null;
		if (!gl || this.programs.has(item.type) || this.pending.has(item.type) || this.isBlocked(item.type)) return;
		this.startPack(gl, item);
	}

	/** False while `prepare` is still busy, so previews can wait without a hitch. */
	isPrepared(item: PackItem): boolean {
		const started = this.pending.get(item.type);
		if (!started || !this.gl || !this.parallel || this.gl.isContextLost()) return true;
		return Boolean(this.gl.getProgramParameter(started.program, this.parallel.COMPLETION_STATUS_KHR));
	}

	/** True for a shader that was switched off because it crashed the GPU. */
	isBlocked(type: string): boolean {
		return (this.strikes.get(type) ?? 0) >= MAX_STRIKES;
	}

	/** What the GPU says about a shader: null when it compiles. */
	compileError(item: PackItem): string | null {
		const gl = this.ensureContext();
		if (!gl) return "the graphics card isn't available";
		this.forget(item.type);
		const started = this.startPack(gl, item);
		const error = this.finishPack(gl, item, started);
		if (gl.isContextLost()) return "it crashed the graphics driver";
		return error;
	}

	/** Drops a compiled shader, for items that were removed. */
	forget(type: string): void {
		const program = this.programs.get(type);
		if (program) this.gl?.deleteProgram(program.program);
		this.programs.delete(type);
		this.pending.delete(type);
	}

	private runPack({
		gl,
		pass: { program, item, shader, params, time },
		input,
		output,
		w,
		h,
		isLast,
	}: {
		gl: WebGL2RenderingContext;
		pass: PlannedPack;
		input: WebGLTexture;
		output: WebGLFramebuffer | null;
		w: number;
		h: number;
		isLast: boolean;
	}) {
		const passes = shader.passes ?? [{}];
		const buffers = new Map<string, PooledTarget>();
		const names = packTargets(shader);
		const { uniforms } = program;
		const values = Object.fromEntries(item.params.map((param) => [param.key, params[param.key] ?? param.default]));
		this.lastUsed.add(item.type);
		gl.useProgram(program.program);
		this.setPackUniforms(gl, program, item, params);
		gl.uniform1i(uniforms.pk_inputImage, 0);
		gl.uniform1f(uniforms.pk_final, isLast ? 1 : 0);
		if (shader.generator) {
			gl.uniform1f(uniforms.pk_opacity, Math.min(1, Math.max(0, Number(values.pack_opacity) / 100)));
			gl.uniform1f(uniforms.pk_under, values.pack_place === "under" ? 1 : 0);
			gl.uniform1i(uniforms.pk_blend, Math.max(0, GENERATOR_BLENDS.findIndex((blend) => blend === values.pack_blend)));
		}
		if (shader.vertex) this.useGeometry(gl, "quad");

		for (const [index, pass] of passes.entries()) {
			const size = {
				width: pass.target ? sizeOf(pass.width, w, w, h, values) : w,
				height: pass.target ? sizeOf(pass.height, h, w, h, values) : h,
			};
			const target = pass.target ? this.acquire(gl, { ...size, float: Boolean(pass.float) && this.halfFloat }) : null;
			gl.bindFramebuffer(gl.FRAMEBUFFER, target?.framebuffer ?? output);
			gl.viewport(0, 0, size.width, size.height);
			gl.clearColor(0, 0, 0, 0);
			gl.clear(gl.COLOR_BUFFER_BIT);
			this.bind(gl, 0, gl.TEXTURE_2D, input);
			for (const [slot, name] of names.entries()) {
				// A buffer that isn't drawn yet (or is being drawn) reads as black.
				this.bind(gl, slot + 1, gl.TEXTURE_2D, buffers.get(name)?.texture ?? this.flat?.black ?? null);
				gl.uniform1i(uniforms[`pk_${name}`], slot + 1);
			}
			this.setClock(gl, program, time, size.width, size.height, index);
			gl.drawArrays(shader.vertex ? gl.TRIANGLE_STRIP : gl.TRIANGLES, 0, shader.vertex ? 4 : 3);
			if (pass.target && target) {
				const old = buffers.get(pass.target);
				if (old) this.pool.push(old);
				buffers.set(pass.target, target);
			}
		}

		if (shader.vertex) this.useGeometry(gl, "triangle");
		gl.viewport(0, 0, w, h);
		this.pool.push(...buffers.values());
		for (const old of this.pool.splice(0, Math.max(0, this.pool.length - MAX_POOLED))) this.dispose(gl, old);
	}

	private setClock(gl: WebGL2RenderingContext, { uniforms }: Program, time: number, w: number, h: number, pass: number) {
		gl.uniform2f(uniforms.RENDERSIZE, w, h);
		gl.uniform1f(uniforms.TIME, time);
		gl.uniform1f(uniforms.TIMEDELTA, 1 / PACK_FPS);
		gl.uniform1i(uniforms.FRAMEINDEX, Math.round(time * PACK_FPS));
		gl.uniform1i(uniforms.PASSINDEX, pass);
		// A fixed day: the clock must not change what an export looks like.
		gl.uniform4f(uniforms.DATE, 2026, 1, 1, time);
	}

	private setPackUniforms(gl: WebGL2RenderingContext, { uniforms }: Program, item: PackItem, params: ParamValues) {
		const defaults = Object.fromEntries(item.params.map((param) => [param.key, param.default]));
		const send: Record<PackUniform["type"], (at: WebGLUniformLocation | null, v: number[]) => void> = {
			float: (at, v) => gl.uniform1fv(at, v),
			int: (at, v) => gl.uniform1iv(at, v.map(Math.round)),
			bool: (at, v) => gl.uniform1i(at, v[0] > 0.5 ? 1 : 0),
			vec2: (at, v) => gl.uniform2fv(at, v),
			vec3: (at, v) => gl.uniform3fv(at, v),
			vec4: (at, v) => gl.uniform4fv(at, v),
			ivec2: (at, v) => gl.uniform2iv(at, v.map(Math.round)),
			ivec3: (at, v) => gl.uniform3iv(at, v.map(Math.round)),
			ivec4: (at, v) => gl.uniform4iv(at, v.map(Math.round)),
		};
		for (const uniform of item.shader?.uniforms ?? []) {
			send[uniform.type](uniforms[uniform.name] ?? null, uniformValues(uniform, params, defaults));
		}
	}

	private useGeometry(gl: WebGL2RenderingContext, shape: "quad" | "triangle") {
		gl.bindBuffer(gl.ARRAY_BUFFER, shape === "quad" ? this.quad : this.triangle);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
	}

	/** Buffers for multi-pass shaders, kept between frames. */
	private acquire(gl: WebGL2RenderingContext, want: { width: number; height: number; float: boolean }): PooledTarget {
		const index = this.pool.findIndex((item) => item.width === want.width && item.height === want.height && item.float === want.float);
		if (index >= 0) return this.pool.splice(index, 1)[0];
		const [target] = this.createTargets({ gl, w: want.width, h: want.height, halfFloat: want.float, count: 1 });
		return { ...target, ...want };
	}

	private dispose(gl: WebGL2RenderingContext, target: Target) {
		gl.deleteTexture(target.texture);
		gl.deleteFramebuffer(target.framebuffer);
	}

	private pictureTexture(gl: WebGL2RenderingContext, key: string, draw: () => TexImageSource): WebGLTexture {
		const known = this.pictures.get(key);
		if (known) {
			this.pictures.delete(key);
			this.pictures.set(key, known);
			return known;
		}
		const picture = draw();
		// The oldest picture makes room, and lends its texture.
		const oldest = this.pictures.size >= MAX_PICTURES ? this.pictures.keys().next().value : undefined;
		const texture = (oldest !== undefined ? this.pictures.get(oldest) : undefined) ?? this.createTexture(gl);
		if (oldest !== undefined) this.pictures.delete(oldest);
		this.pictures.set(key, texture);
		this.bind(gl, 0, gl.TEXTURE_2D, texture);
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
		return texture;
	}

	private getPackProgram(item: PackItem): Program | null {
		if (this.isBlocked(item.type)) return null;
		const cached = this.programs.get(item.type);
		if (cached !== undefined) return cached;
		const gl = this.gl as WebGL2RenderingContext;
		const error = this.finishPack(gl, item, this.pending.get(item.type) ?? this.startPack(gl, item));
		if (error) console.error(`Shader "${item.type}" failed: ${error}`);
		return this.programs.get(item.type) ?? null;
	}

	private startPack(gl: WebGL2RenderingContext, item: PackItem) {
		const compile = (kind: number, code: string) => {
			const shader = gl.createShader(kind) as WebGLShader;
			gl.shaderSource(shader, code);
			gl.compileShader(shader);
			return shader;
		};
		const vertex = compile(gl.VERTEX_SHADER, packVertexSource(item.kind === "effect" ? item.shader : undefined));
		const fragment = compile(gl.FRAGMENT_SHADER, packFragmentSource(item));
		const program = gl.createProgram() as WebGLProgram;
		gl.attachShader(program, vertex);
		gl.attachShader(program, fragment);
		gl.bindAttribLocation(program, 0, "a_position");
		gl.linkProgram(program);
		const started = { program, vertex, fragment };
		this.pending.set(item.type, started);
		return started;
	}

	private finishPack(
		gl: WebGL2RenderingContext,
		item: PackItem,
		{ program, vertex, fragment }: { program: WebGLProgram; vertex: WebGLShader; fragment: WebGLShader },
	): string | null {
		this.pending.delete(item.type);
		if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
			const log = gl.getShaderInfoLog(fragment) || gl.getShaderInfoLog(vertex) || gl.getProgramInfoLog(program);
			// A lost context isn't the shader's verdict; it is tried again later.
			if (!gl.isContextLost()) this.programs.set(item.type, null);
			gl.deleteProgram(program);
			return (log || "it doesn't compile").replaceAll("\u0000", "").trim();
		}
		const uniforms: Program["uniforms"] = {};
		const active = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
		for (let index = 0; index < active; index++) {
			const name = gl.getActiveUniform(program, index)?.name;
			if (name) uniforms[name] = gl.getUniformLocation(program, name);
		}
		this.programs.set(item.type, { program, uniforms });
		gl.deleteShader(vertex);
		gl.deleteShader(fragment);
		return null;
	}

	private plan(effects: GpuEffectInstance[], gl: WebGL2RenderingContext): Array<PlannedPass | PlannedPack> {
		const planned: Array<PlannedPass | PlannedPack> = [];
		for (const effect of effects) {
			const config = effect.trial ? undefined : effectsRegistry.get(effect.type).renderer.gpu;
			const item = effect.trial ?? config?.pack;
			if (item?.shader) {
				const program = this.getPackProgram(item);
				if (program) planned.push({ kind: "pack", program, item, shader: item.shader, params: effect.params, time: effect.time });
				continue;
			}
			const program = config
				? this.getProgram({ type: effect.type, shader: config.shader })
				: null;
			if (!config || !program) continue;

			const values = new Float32Array(MAX_PARAMS);
			values.set(config.uniforms(effect.params).slice(0, MAX_PARAMS));
			const curveData = config.curve?.(effect.params);
			const lutData = config.lut?.(effect.params);
			const curve = curveData ? this.curveTexture(gl, curveData) : null;
			const lut = lutData ? this.lutTexture(gl, lutData) : null;
			const count = Math.min(3, Math.max(1, config.passes ?? 1));
			for (let pass = 0; pass < count; pass++) {
				planned.push({
					kind: "pass",
					program,
					values,
					time: effect.time,
					pass,
					first: pass === 0,
					curve,
					lut,
				});
			}
		}
		return planned;
	}

	private bind(
		gl: WebGL2RenderingContext,
		unit: number,
		target: number,
		texture: WebGLTexture | null,
	) {
		gl.activeTexture(gl.TEXTURE0 + unit);
		gl.bindTexture(target, texture);
	}

	private ensureContext(): WebGL2RenderingContext | null {
		if (this.gl && !this.gl.isContextLost()) return this.gl;
		if (typeof OffscreenCanvas === "undefined") return null;
		if (this.gl) {
			for (const type of this.lastUsed) this.strikes.set(type, (this.strikes.get(type) ?? 0) + 1);
		}
		this.lastUsed.clear();
		this.pool = [];
		this.pictures.clear();
		this.pending.clear();

		this.programs.clear();
		this.targets = [];
		this.targetSize = "";
		this.curves.clear();
		this.luts.clear();
		this.canvas = new OffscreenCanvas(2, 2);
		const gl = this.canvas.getContext("webgl2", { premultipliedAlpha: true });
		this.gl = gl;
		if (!gl) return null;

		this.halfFloat = Boolean(
			gl.getExtension("EXT_color_buffer_float") ||
				gl.getExtension("EXT_color_buffer_half_float"),
		);

		// One triangle that covers the whole viewport.
		const buffer = (corners: number[]) => {
			const made = gl.createBuffer();
			gl.bindBuffer(gl.ARRAY_BUFFER, made);
			gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(corners), gl.STATIC_DRAW);
			return made;
		};
		// Shaders with their own vertex stage may move the corners, so they get real ones.
		this.quad = buffer([-1, -1, 1, -1, -1, 1, 1, 1]);
		this.triangle = buffer([-1, -1, 3, -1, -1, 3]);
		gl.enableVertexAttribArray(0);
		this.useGeometry(gl, "triangle");
		this.parallel = gl.getExtension("KHR_parallel_shader_compile");
		const flat = (value: number) => {
			const texture = this.createTexture(gl);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([value, value, value, 255]));
			return texture;
		};
		this.flat = { black: flat(0), white: flat(255) };
		this.source = this.createTexture(gl);

		// What a sampler reads when an effect has no curve or cube of its own.
		const ramp = new Float32Array(256 * 4);
		for (let i = 0; i < 256; i++) ramp.set([i / 255, i / 255, i / 255, 1], i * 4);
		this.identityCurve = this.uploadCurve(gl, ramp);
		this.identityLut = this.uploadLut(gl, 2, new Float32Array(8 * 4).fill(0));
		return gl;
	}

	private createTexture(gl: WebGL2RenderingContext): WebGLTexture {
		const texture = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		return texture;
	}

	private uploadCurve(gl: WebGL2RenderingContext, data: Float32Array): WebGLTexture {
		const texture = this.createTexture(gl);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 256, 1, 0, gl.RGBA, gl.FLOAT, data);
		return texture;
	}

	private uploadLut(gl: WebGL2RenderingContext, size: number, data: Float32Array): WebGLTexture {
		const texture = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_3D, texture);
		gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) {
			gl.texParameteri(gl.TEXTURE_3D, wrap, gl.CLAMP_TO_EDGE);
		}
		gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, size, size, size, 0, gl.RGBA, gl.FLOAT, data);
		return texture;
	}

	private remember<T extends WebGLTexture>(
		gl: WebGL2RenderingContext,
		cache: Map<string, T>,
		key: string,
		make: () => T,
	): T {
		const found = cache.get(key);
		if (found) {
			cache.delete(key);
			cache.set(key, found);
			return found;
		}
		const created = make();
		cache.set(key, created);
		for (const [oldKey, old] of cache) {
			if (cache.size <= MAX_CACHED_TEXTURES) break;
			gl.deleteTexture(old);
			cache.delete(oldKey);
		}
		return created;
	}

	private curveTexture(gl: WebGL2RenderingContext, curve: CurveTexture) {
		return this.remember(gl, this.curves, curve.key, () => this.uploadCurve(gl, curve.data));
	}

	private lutTexture(gl: WebGL2RenderingContext, lut: LutTexture) {
		return this.remember(gl, this.luts, lut.key, () => this.uploadLut(gl, lut.size, lut.data));
	}

	private getTarget({ index, w, h }: { index: number; w: number; h: number }) {
		const gl = this.gl as WebGL2RenderingContext;
		if (this.targetSize !== `${w}x${h}`) {
			for (const target of this.targets) {
				gl.deleteTexture(target.texture);
				gl.deleteFramebuffer(target.framebuffer);
			}
			this.targets = this.createTargets({ gl, w, h, halfFloat: this.halfFloat });
			if (this.halfFloat && !this.targets.every((target) => this.isComplete(gl, target))) {
				// This GPU can't draw into half floats after all.
				this.halfFloat = false;
				for (const target of this.targets) {
					gl.deleteTexture(target.texture);
					gl.deleteFramebuffer(target.framebuffer);
				}
				this.targets = this.createTargets({ gl, w, h, halfFloat: false });
			}
			this.targetSize = `${w}x${h}`;
		}
		return this.targets[index];
	}

	private createTargets({
		gl,
		w,
		h,
		halfFloat,
		count = TARGET_COUNT,
	}: {
		gl: WebGL2RenderingContext;
		w: number;
		h: number;
		halfFloat: boolean;
		count?: number;
	}): Target[] {
		return Array.from({ length: count }, () => {
			const texture = this.createTexture(gl);
			gl.texImage2D(
				gl.TEXTURE_2D,
				0,
				halfFloat ? gl.RGBA16F : gl.RGBA,
				w,
				h,
				0,
				gl.RGBA,
				halfFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,
				null,
			);
			const framebuffer = gl.createFramebuffer();
			gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
			gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
			return { texture, framebuffer };
		});
	}

	private isComplete(gl: WebGL2RenderingContext, target: Target) {
		gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
		return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
	}

	private getProgram({ type, shader }: { type: string; shader: string }) {
		const cached = this.programs.get(type);
		if (cached !== undefined) return cached;

		const gl = this.gl as WebGL2RenderingContext;
		const compile = (kind: number, code: string) => {
			const compiled = gl.createShader(kind) as WebGLShader;
			gl.shaderSource(compiled, code);
			gl.compileShader(compiled);
			return compiled;
		};
		const vertex = compile(gl.VERTEX_SHADER, VERTEX_SHADER);
		const fragment = compile(gl.FRAGMENT_SHADER, fragmentSource(shader));
		const program = gl.createProgram() as WebGLProgram;
		gl.attachShader(program, vertex);
		gl.attachShader(program, fragment);
		gl.bindAttribLocation(program, 0, "a_position");
		gl.linkProgram(program);

		let result: Program | null = null;
		if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
			result = {
				program,
				uniforms: Object.fromEntries(
					UNIFORM_NAMES.map((name) => [name, gl.getUniformLocation(program, name)]),
				),
			};
		} else {
			console.error(
				`Effect shader "${type}" failed: ${gl.getShaderInfoLog(fragment) || gl.getProgramInfoLog(program)}`,
			);
		}
		this.programs.set(type, result);
		return result;
	}
}

export const fxRenderer = new FxRenderer();
