// Wraps the shaders of imported and library items (see packs/) so they run on
// WebGL2 next to the app's own effects. Pure strings, usable by the shader lab.
//
// Pictures arrive premultiplied with uv.y = 1.0 at the top, like everywhere in
// this folder.

import type { PackItem, PackShader } from "@/packs/types";
import { GENERATOR_BLENDS } from "@/packs/settings";

/** Frames per second the frame counters of imported shaders assume. */
export const PACK_FPS = 30;

const PRELUDE = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

const declareUniforms = (shader: PackShader) => shader.uniforms.map(({ name, type }) => `uniform ${type} ${name};`).join("\n");

const DCTL_HELPERS = ["float", "vec2", "vec3", "vec4"]
	.map(
		(type) => `${type} pk_round(${type} x) { return sign(x) * floor(abs(x) + 0.5); }
${type} pk_fmod(${type} a, ${type} b) { return a - b * trunc(a / b); }`,
	)
	.join("\n")
	.concat(`
float pk_pow(float x, float y) {
	if (x > 0.0) return pow(x, y);
	if (x == 0.0) return y == 0.0 ? 1.0 : 0.0;
	return fract(y) == 0.0 ? pow(-x, y) * (mod(y, 2.0) == 0.0 ? 1.0 : -1.0) : 0.0;
}
vec2 pk_pow(vec2 x, vec2 y) { return vec2(pk_pow(x.x, y.x), pk_pow(x.y, y.y)); }
vec3 pk_pow(vec3 x, vec3 y) { return vec3(pk_pow(x.xy, y.xy), pk_pow(x.z, y.z)); }
vec4 pk_pow(vec4 x, vec4 y) { return vec4(pk_pow(x.xy, y.xy), pk_pow(x.zw, y.zw)); }
`);

/** The functions ISF calls to read one picture. */
function imageReader(name: string, read: string): string {
	return `uniform sampler2D pk_${name};
vec4 isf_norm_${name}(vec2 p) { ${read} }
vec4 isf_norm_${name}(vec2 p, float bias) { return isf_norm_${name}(p); }
vec4 isf_lod_${name}(vec2 p, float lod) { return isf_norm_${name}(p); }
vec2 isf_size_${name}() { return vec2(textureSize(pk_${name}, 0)); }
vec4 isf_pixel_${name}(vec2 p) { return isf_norm_${name}(p / isf_size_${name}()); }
vec4 isf_this_${name}() { return isf_norm_${name}(isf_FragNormCoord); }`;
}

const READ_SOURCE = "vec4 c = textureLod(pk_inputImage, p, 0.0); return c.a > 0.0 ? vec4(c.rgb / c.a, c.a) : c;";

const ISF_GLOBALS = `uniform vec2 RENDERSIZE;
uniform float TIME;
uniform float TIMEDELTA;
uniform int FRAMEINDEX;
uniform int PASSINDEX;
uniform vec4 DATE;
int pk_turns = 0;
`;

const targetsOf = (shader: PackShader) => (shader.passes ?? []).flatMap((pass) => (pass.target ? [pass.target] : []));

/** Named buffers a multi-pass shader draws into, each once. */
export const packTargets = (shader: PackShader): string[] => [...new Set(targetsOf(shader))];

function blendSource(): string {
	const formulas: Record<(typeof GENERATOR_BLENDS)[number], string> = {
		normal: "b",
		screen: "1.0 - (1.0 - a) * (1.0 - b)",
		multiply: "a * b",
		overlay: "mix(2.0 * a * b, 1.0 - 2.0 * (1.0 - a) * (1.0 - b), step(0.5, a))",
		add: "min(a + b, 1.0)",
		"soft-light": "mix(2.0 * a * b + a * a * (1.0 - 2.0 * b), sqrt(a) * (2.0 * b - 1.0) + 2.0 * a * (1.0 - b), step(0.5, b))",
		difference: "abs(a - b)",
	};
	return `vec3 pk_mixed(vec3 a, vec3 b) {
${GENERATOR_BLENDS.map((name, index) => `	if (pk_blend == ${index}) return ${formulas[name]};`).join("\n")}
	return b;
}`;
}

/** Puts a finished colour out: straight in, premultiplied and tidy out. */
const FINISH = `
uniform float pk_final;
out vec4 pk_out;
void pk_finish(vec4 c) {
	c.a = clamp(c.a, 0.0, 1.0);
	c.rgb = pk_final > 0.5 ? clamp(c.rgb, 0.0, 1.0) : clamp(c.rgb, 0.0, 64.0);
	pk_out = vec4(c.rgb * c.a, c.a);
}`;

function isfEffect(shader: PackShader): string {
	const targets = packTargets(shader);
	const last = (shader.passes?.length ?? 1) - 1;
	const compose = shader.generator
		? `	vec4 below = isf_norm_inputImage(isf_FragNormCoord);
	float amount = clamp(c.a, 0.0, 1.0) * pk_opacity;
	c.rgb = clamp(c.rgb, 0.0, 1.0);
	if (pk_under > 0.5) {
		float a = below.a + amount * (1.0 - below.a);
		c = vec4(a > 0.0 ? (below.rgb * below.a + c.rgb * amount * (1.0 - below.a)) / a : vec3(0.0), a);
	} else {
		vec3 mixed = mix(c.rgb, pk_mixed(clamp(below.rgb, 0.0, 1.0), c.rgb), below.a);
		float a = amount + below.a * (1.0 - amount);
		c = vec4(a > 0.0 ? (mixed * amount + below.rgb * below.a * (1.0 - amount)) / a : vec3(0.0), a);
	}`
		: shader.keepAlpha
			? "	c.a = min(c.a, isf_norm_inputImage(isf_FragNormCoord).a);"
			: "";
	return `${PRELUDE}in vec2 isf_FragNormCoord;
${ISF_GLOBALS}vec4 isf_FragColor = vec4(0.0);
${imageReader("inputImage", READ_SOURCE)}
${targets.map((name) => imageReader(name, `return textureLod(pk_${name}, p, 0.0);`)).join("\n")}
${declareUniforms(shader)}
${shader.generator ? `uniform float pk_opacity;\nuniform float pk_under;\nuniform int pk_blend;\n${blendSource()}` : ""}
${shader.fragment}
${FINISH}
void main() {
	pk_init();
	isf_main();
	vec4 c = isf_FragColor;
	if (PASSINDEX < ${last}) {
		pk_out = c;
		return;
	}
${compose}
	pk_finish(c);
}`;
}

function dctlEffect(shader: PackShader): string {
	return `${PRELUDE}in vec2 isf_FragNormCoord;
${ISF_GLOBALS}uniform sampler2D pk_inputImage;
#define pk_frame FRAMEINDEX
vec2 pk_size() { return RENDERSIZE; }
vec4 pk_source(vec2 p) { ${READ_SOURCE} }
float pk_tex(int channel, vec2 at) {
	return pk_source(vec2(at.x + 0.5, RENDERSIZE.y - at.y - 0.5) / RENDERSIZE)[channel];
}
${DCTL_HELPERS}
${declareUniforms(shader)}
${shader.fragment}
${FINISH}
void main() {
	pk_init();
	vec4 c = pk_dctl(isf_FragNormCoord);
	${shader.keepAlpha ? "c.a = min(c.a, pk_source(isf_FragNormCoord).a);" : ""}
	pk_finish(c);
}`;
}

export function packVertexSource(shader: PackShader | undefined): string {
	const base = `${PRELUDE}in vec2 a_position;
out vec2 isf_FragNormCoord;
`;
	if (!shader?.vertex) {
		return `${base}void main() {
	isf_FragNormCoord = a_position * 0.5 + 0.5;
	gl_Position = vec4(a_position, 0.0, 1.0);
}`;
	}
	return `${base}${ISF_GLOBALS}${declareUniforms(shader)}
void isf_vertShaderInit() {
	isf_FragNormCoord = a_position * 0.5 + 0.5;
	gl_Position = vec4(a_position, 0.0, 1.0);
}
${shader.vertex}
void main() {
	isf_vertShaderInit();
	pk_init();
	isf_main();
}`;
}

/**
 * A two-picture transition. Transparent clips are handled by drawing the
 * transition over black and again over white: where the two differ, the result
 * is see-through. It works for any shader, also those that ignore alpha.
 */
function transitionSource(item: PackItem, shader: PackShader): string {
	const isIsf = item.format === "isf";
	const read = (side: string) => `vec4 pk_${side}(vec2 uv) {
	return vec4(pk_over > 0.5 ? textureLod(pk_${side}White, uv, 0.0).rgb : textureLod(pk_${side}Black, uv, 0.0).rgb, 1.0);
}`;
	const isfReader = (name: string, side: string) => `vec4 isf_norm_${name}(vec2 p) { return pk_${side}(p); }
vec4 isf_norm_${name}(vec2 p, float bias) { return pk_${side}(p); }
vec4 isf_lod_${name}(vec2 p, float lod) { return pk_${side}(p); }
vec2 isf_size_${name}() { return RENDERSIZE; }
vec4 isf_pixel_${name}(vec2 p) { return pk_${side}(p / RENDERSIZE); }
vec4 isf_this_${name}() { return pk_${side}(isf_FragNormCoord); }`;
	return `${PRELUDE}in vec2 isf_FragNormCoord;
${ISF_GLOBALS}uniform float progress;
uniform float ratio;
uniform float pk_seeThrough;
uniform sampler2D pk_fromBlack;
uniform sampler2D pk_fromWhite;
uniform sampler2D pk_toBlack;
uniform sampler2D pk_toWhite;
float pk_over = 0.0;
${read("from")}
${read("to")}
vec4 getFromColor(vec2 uv) { return pk_from(uv); }
vec4 getToColor(vec2 uv) { return pk_to(uv); }
#define pk_frame FRAMEINDEX
vec2 pk_size() { return RENDERSIZE; }
float pk_tex(int channel, vec2 at) {
	vec2 uv = vec2(at.x + 0.5, RENDERSIZE.y - at.y - 0.5) / RENDERSIZE;
	return channel < 4 ? pk_from(uv)[channel] : pk_to(uv)[channel - 4];
}
${item.format === "dctl" ? DCTL_HELPERS : ""}
${isIsf ? `vec4 isf_FragColor = vec4(0.0);\n${isfReader("startImage", "from")}\n${isfReader("endImage", "to")}` : ""}
${declareUniforms(shader)}
${shader.fragment}
out vec4 pk_out;
vec4 pk_result(float over) {
	pk_over = over;
	pk_turns = 0;
	pk_init();
	${isIsf ? "isf_FragColor = vec4(0.0);\n	isf_main();\n	vec4 c = isf_FragColor;" : "vec4 c = transition(isf_FragNormCoord);"}
	c.a = clamp(c.a, 0.0, 1.0);
	// Transitions return vec4(0.0) where they draw nothing, so colour is premultiplied.
	return vec4(clamp(c.rgb, 0.0, 1.0) + over * (1.0 - c.a), c.a);
}
void main() {
	vec4 black = pk_result(0.0);
	float a = black.a;
	if (pk_seeThrough > 0.5) {
		vec3 white = pk_result(1.0).rgb;
		a = clamp(1.0 - dot(white - black.rgb, vec3(1.0 / 3.0)), 0.0, 1.0);
	}
	pk_out = vec4(min(black.rgb, a), a);
}`;
}

export function packFragmentSource(item: PackItem): string {
	const { shader } = item;
	if (!shader) throw new Error(`${item.type} has no shader`);
	if (item.kind === "transition") return transitionSource(item, shader);
	return item.format === "dctl" ? dctlEffect(shader) : isfEffect(shader);
}
