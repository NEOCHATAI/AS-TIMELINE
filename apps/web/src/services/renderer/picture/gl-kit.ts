// A small WebGL2 toolbox for passes that work on whole pictures: programs,
// uploads and off-screen surfaces are kept by name and rebuilt after the
// graphics card resets.
//
// Everywhere in here, row 0 of a texture is the top of the picture. Only the
// draw to the canvas turns it over.

export interface Surface {
	texture: WebGLTexture;
	framebuffer: WebGLFramebuffer;
	width: number;
	height: number;
}

type Format = "colour" | "vectors" | "pair";
type UniformValue = number | readonly number[] | Float32Array | { int: number };

interface Program {
	program: WebGLProgram;
	uniforms: Map<string, WebGLUniformLocation>;
}

const VERTEX = `#version 300 es
in vec2 a_position;
uniform float u_flip;
out vec2 v_uv;
void main() {
	vec2 uv = a_position * 0.5 + 0.5;
	v_uv = vec2(uv.x, mix(uv.y, 1.0 - uv.y, u_flip));
	gl_Position = vec4(a_position, 0.0, 1.0);
}`;

export class GlKit {
	private readonly maxUploads: number;
	private made: OffscreenCanvas | null = null;
	private gl: WebGL2RenderingContext | null = null;
	private isFloat = false;
	private sharp: EXT_texture_filter_anisotropic | null = null;
	private programs = new Map<string, Program | null>();
	private uploads = new Map<string, { texture: WebGLTexture; version: unknown }>();
	private surfaces = new Map<string, Surface & { format: Format }>();

	constructor({ maxUploads = 12 }: { maxUploads?: number } = {}) {
		this.maxUploads = maxUploads;
	}

	/** Made when it's first needed: pages are also put together where there is no canvas. */
	get canvas(): OffscreenCanvas {
		this.made ??= new OffscreenCanvas(1, 1);
		return this.made;
	}

	/** False when this computer can't run these passes. */
	start(): boolean {
		if (this.gl && !this.gl.isContextLost()) return true;
		this.programs.clear();
		this.uploads.clear();
		this.surfaces.clear();
		const gl = this.canvas.getContext("webgl2", {
			alpha: true,
			antialias: false,
			depth: false,
			premultipliedAlpha: true,
			preserveDrawingBuffer: true,
			powerPreference: "high-performance",
		});
		if (!gl || gl.isContextLost()) {
			this.gl = null;
			return false;
		}
		this.gl = gl;
		this.isFloat = Boolean(gl.getExtension("EXT_color_buffer_float") ?? gl.getExtension("EXT_color_buffer_half_float"));
		this.sharp = gl.getExtension("EXT_texture_filter_anisotropic");
		gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
		return true;
	}

	/** Surfaces that hold vectors need this. */
	get hasFloat(): boolean {
		return this.isFloat;
	}

	resize({ width, height }: { width: number; height: number }): void {
		if (this.canvas.width !== width) this.canvas.width = width;
		if (this.canvas.height !== height) this.canvas.height = height;
	}

	/** Puts a picture on the card, unless `key` already holds this `version`. A function is only asked for the picture when it's needed. */
	upload({
		key,
		source,
		version,
		hasSmaller = false,
	}: {
		key: string;
		source: TexImageSource | (() => TexImageSource);
		version: unknown;
		/** Also keeps smaller copies, for pictures that are drawn small or at an angle. */
		hasSmaller?: boolean;
	}): WebGLTexture {
		const gl = this.gl as WebGL2RenderingContext;
		const known = this.uploads.get(key);
		this.uploads.delete(key);
		const entry = known ?? { texture: this.createTexture(gl), version: undefined };
		this.uploads.set(key, entry);
		if (known && known.version === version) return known.texture;
		const picture = typeof source === "function" ? source() : source;
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, entry.texture);
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
		if (hasSmaller) this.addSmaller(gl);
		entry.version = version;
		for (const [oldKey, old] of this.uploads) {
			if (this.uploads.size <= this.maxUploads) break;
			gl.deleteTexture(old.texture);
			this.uploads.delete(oldKey);
		}
		return entry.texture;
	}

	/** An off-screen picture that stays until the same name asks for another size. */
	surface({ key, width, height, format = "colour" }: { key: string; width: number; height: number; format?: Format }): Surface {
		const gl = this.gl as WebGL2RenderingContext;
		const known = this.surfaces.get(key);
		if (known && known.width === width && known.height === height && known.format === format) return known;
		if (known) {
			gl.deleteTexture(known.texture);
			gl.deleteFramebuffer(known.framebuffer);
		}
		const texture = this.createTexture(gl);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, texture);
		if (format === "vectors") gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
		else if (format === "pair") gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, width, height, 0, gl.RG, gl.UNSIGNED_BYTE, null);
		else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
		const framebuffer = gl.createFramebuffer() as WebGLFramebuffer;
		gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
		const surface = { texture, framebuffer, width, height, format };
		this.surfaces.set(key, surface);
		return surface;
	}

	/** Fills in the smaller versions of a surface. */
	shrink(surface: Surface): void {
		const gl = this.gl as WebGL2RenderingContext;
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, surface.texture);
		this.addSmaller(gl);
	}

	private addSmaller(gl: WebGL2RenderingContext): void {
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
		if (this.sharp) gl.texParameterf(gl.TEXTURE_2D, this.sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
		gl.generateMipmap(gl.TEXTURE_2D);
	}

	/** Makes a surface, or the canvas, see-through. */
	clear(to: Surface | null): void {
		const gl = this.gl as WebGL2RenderingContext;
		gl.bindFramebuffer(gl.FRAMEBUFFER, to?.framebuffer ?? null);
		gl.clearColor(0, 0, 0, 0);
		gl.clear(gl.COLOR_BUFFER_BIT);
	}

	/** Runs a fragment shader over a surface, or over the canvas. False if it can't run. */
	draw({
		shader,
		to,
		textures,
		uniforms = {},
		isOver = false,
		isAdded = false,
	}: {
		shader: string;
		to: Surface | null;
		textures: Record<string, WebGLTexture>;
		uniforms?: Record<string, UniformValue>;
		/** Lays the result over what is there, instead of replacing it. */
		isOver?: boolean;
		/** Adds the result to what is there. */
		isAdded?: boolean;
	}): boolean {
		const gl = this.gl as WebGL2RenderingContext;
		const program = this.program(shader);
		if (!program) return false;
		gl.bindFramebuffer(gl.FRAMEBUFFER, to?.framebuffer ?? null);
		gl.viewport(0, 0, to?.width ?? this.canvas.width, to?.height ?? this.canvas.height);
		gl.useProgram(program.program);
		for (const [unit, [name, texture]] of Object.entries(textures).entries()) {
			gl.activeTexture(gl.TEXTURE0 + unit);
			gl.bindTexture(gl.TEXTURE_2D, texture);
			gl.uniform1i(program.uniforms.get(name) ?? null, unit);
		}
		gl.uniform1f(program.uniforms.get("u_flip") ?? null, to ? 0 : 1);
		for (const [name, value] of Object.entries(uniforms)) this.setUniform(gl, program.uniforms.get(name), value);
		if (isOver || isAdded) gl.enable(gl.BLEND);
		else gl.disable(gl.BLEND);
		gl.blendFunc(gl.ONE, isAdded ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		return true;
	}

	private setUniform(gl: WebGL2RenderingContext, at: WebGLUniformLocation | undefined, value: UniformValue): void {
		if (!at) return;
		if (typeof value === "number") gl.uniform1f(at, value);
		else if ("int" in value) gl.uniform1i(at, value.int);
		else if (value.length === 2) gl.uniform2fv(at, value);
		else if (value.length === 3) gl.uniform3fv(at, value);
		else if (value.length === 4) gl.uniform4fv(at, value);
		else if (value.length === 9) gl.uniformMatrix3fv(at, false, value);
		else throw new Error(`No uniform has ${value.length} numbers`);
	}

	private createTexture(gl: WebGL2RenderingContext): WebGLTexture {
		const texture = gl.createTexture() as WebGLTexture;
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		return texture;
	}

	private program(fragment: string): Program | null {
		const known = this.programs.get(fragment);
		if (known !== undefined) return known;
		const gl = this.gl as WebGL2RenderingContext;
		const compile = (kind: number, code: string) => {
			const shader = gl.createShader(kind) as WebGLShader;
			gl.shaderSource(shader, code);
			gl.compileShader(shader);
			return shader;
		};
		const parts = [compile(gl.VERTEX_SHADER, VERTEX), compile(gl.FRAGMENT_SHADER, `#version 300 es\nprecision highp float;\nprecision highp int;\nin vec2 v_uv;\nout vec4 colour;\n${fragment}`)];
		const program = gl.createProgram() as WebGLProgram;
		for (const part of parts) gl.attachShader(program, part);
		gl.bindAttribLocation(program, 0, "a_position");
		gl.linkProgram(program);
		if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
			console.error("Picture shader failed:", parts.map((part) => gl.getShaderInfoLog(part)).join("\n"));
			if (!gl.isContextLost()) this.programs.set(fragment, null);
			return null;
		}
		const uniforms = new Map<string, WebGLUniformLocation>();
		const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
		for (let index = 0; index < count; index++) {
			const name = gl.getActiveUniform(program, index)?.name;
			const at = name && gl.getUniformLocation(program, name);
			if (name && at) uniforms.set(name.replace(/\[0\]$/, ""), at);
		}
		const built = { program, uniforms };
		this.programs.set(fragment, built);
		return built;
	}
}
