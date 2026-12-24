// The GLSL that every effect shares. Pure strings, so the shader lab in
// shell/test can compile it without the rest of the app.
//
// An effect shader defines `vec4 effect(vec2 uv)`. uv.y = 1.0 is the top of the
// picture and colour is straight (not premultiplied). Numbers from the effect's
// parameters arrive as P(0), P(1), ... (or u_a .. u_d for the first four).

/** Most numbers one effect can take. */
export const MAX_PARAMS = 24;

export const VERTEX_SHADER = `#version 300 es
in vec2 a_position;
out vec2 v_uv;
void main() {
	v_uv = a_position * 0.5 + 0.5;
	gl_Position = vec4(a_position, 0.0, 1.0);
}`;

const HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
uniform sampler2D u_image;     // what the effect is applied to
uniform sampler2D u_original;  // the picture before this effect's first pass
uniform sampler2D u_curve;     // 256x1: red, green and blue curves
uniform sampler3D u_lut;       // colour lookup cube
uniform vec2 u_resolution;
uniform float u_time;          // seconds into the clip
uniform vec4 u_p[${MAX_PARAMS / 4}];
uniform int u_pass;            // 0 .. passes-1
uniform float u_final;         // 1.0 on the last pass of the last effect
in vec2 v_uv;
out vec4 outColor;

float P(int i) { return u_p[i >> 2][i & 3]; }
#define u_a P(0)
#define u_b P(1)
#define u_c P(2)
#define u_d P(3)

vec4 tex(vec2 uv) {
	vec4 c = texture(u_image, clamp(uv, 0.0, 1.0));
	return c.a > 0.0 ? vec4(c.rgb / c.a, c.a) : c;
}
vec4 orig(vec2 uv) {
	vec4 c = texture(u_original, clamp(uv, 0.0, 1.0));
	return c.a > 0.0 ? vec4(c.rgb / c.a, c.a) : c;
}
/** One pixel of a 1080-high picture, in uv units. */
vec2 px1080() { return vec2(u_resolution.y / 1080.0) / u_resolution; }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float hash12(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}
vec2 hash22(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.xx + p3.yz) * p3.zy);
}
vec3 saturate3(vec3 c, float amount) { return mix(vec3(luma(c)), c, amount); }
vec2 rot2(vec2 v, float a) { float s = sin(a), k = cos(a); return vec2(k * v.x - s * v.y, s * v.x + k * v.y); }

vec3 srgb2lin(vec3 c) {
	c = max(c, 0.0);
	return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
vec3 lin2srgb(vec3 c) {
	c = max(c, 0.0);
	return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
vec3 rgb2hsv(vec3 c) {
	vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
	vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
	vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
	float d = q.x - min(q.w, q.y);
	float e = 1.0e-10;
	return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}
vec3 hsv2rgb(vec3 c) {
	vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
	vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
	return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}
/** Smooth value noise, 0..1. */
float vnoise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x),
		mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p, int octaves) {
	float sum = 0.0, amp = 0.5;
	for (int i = 0; i < 8; i++) {
		if (i >= octaves) break;
		sum += amp * vnoise(p);
		p = rot2(p, 0.5) * 2.03 + 17.0;
		amp *= 0.5;
	}
	return sum;
}
/** Red, green and blue curves, then the master curve (already combined). */
vec3 applyCurve(vec3 c) {
	vec3 x = clamp(c, 0.0, 1.0) * (255.0 / 256.0) + 0.5 / 256.0;
	return vec3(texture(u_curve, vec2(x.r, 0.5)).r, texture(u_curve, vec2(x.g, 0.5)).g, texture(u_curve, vec2(x.b, 0.5)).b);
}
/** Looks up a colour in the cube. */
vec3 applyLut(vec3 c) {
	float n = float(textureSize(u_lut, 0).x);
	vec3 x = clamp(c, 0.0, 1.0) * ((n - 1.0) / n) + 0.5 / n;
	return texture(u_lut, x).rgb;
}
`;

const FOOTER = `
void main() {
	vec4 c = effect(v_uv);
	c.a = clamp(c.a, 0.0, 1.0);
	// In between passes colour keeps its headroom; the picture is clipped once, at the end.
	c.rgb = u_final > 0.5 ? clamp(c.rgb, 0.0, 1.0) : max(c.rgb, 0.0);
	outColor = vec4(c.rgb * c.a, c.a);
}`;

export function fragmentSource(effectShader: string): string {
	return `${HEADER}\n${effectShader}\n${FOOTER}`;
}

export const UNIFORM_NAMES = [
	"u_image",
	"u_original",
	"u_curve",
	"u_lut",
	"u_resolution",
	"u_time",
	"u_p",
	"u_pass",
	"u_final",
] as const;
