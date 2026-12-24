// Noise, blur, sharpen, distortion and keying effects. Sizes are in pixels of a
// 1080-high picture so a look is the same at any resolution.

import type { EffectDefinition } from "@/effects/types";
import { bool, choice, color, num, proEffect } from "./gpu-helpers";

const NOISE = "Noise & grain";
const BLUR = "Blur & sharpen";
const DISTORT = "Distort";
const KEY = "Keying";
const STYLE = "Stylize";

/** Shared by the blur-based effects: one separable gaussian pass along `dir` (pixels of a 1080-high picture). */
const GAUSS = `
vec4 gauss(vec2 uv, vec2 dir, float sigma) {
	// 33 taps spread over +-3 sigma. The picture is premultiplied, so averaging is already correct.
	vec4 acc = vec4(0.0);
	float total = 0.0;
	float step1 = max(sigma * 3.0 / 16.0, 0.35);
	for (int i = -16; i <= 16; i++) {
		float x = float(i) * step1;
		float w = exp(-0.5 * (x * x) / max(sigma * sigma, 0.0001));
		acc += texture(u_image, clamp(uv + dir * px1080() * x, 0.0, 1.0)) * w;
		total += w;
	}
	return acc / total;
}
vec4 unpremul(vec4 c) { return c.a > 0.0 ? vec4(c.rgb / c.a, c.a) : c; }
`;

export const filterEffectDefinitions: EffectDefinition[] = [
	// ---------------------------------------------------------------- noise
	proEffect({
		type: "hide-area",
		name: "Hide area",
		category: BLUR,
		keywords: ["censor", "face", "number plate", "mosaic", "privacy", "blur", "pixelate"],
		params: [
			choice("look", "Look", "blur", [["blur", "Blur"], ["pixels", "Pixels"], ["black", "Black"]]),
			choice("shape", "Shape", "oval", [["oval", "Oval"], ["box", "Box"]]),
			num("x", "Across", 50, -50, 150, { step: 0.1 }),
			num("y", "Down", 50, -50, 150, { step: 0.1 }),
			num("width", "Width", 25, 0, 200, { step: 0.1 }),
			num("height", "Height", 35, 0, 200, { step: 0.1 }),
			num("turn", "Turn", 0, -3600, 3600, { scale: 57.29578 }),
			num("amount", "Amount", 50, 0, 100),
			num("soft", "Soft edge", 15, 0, 100),
		],
		passes: 2,
		shader: `
		float inside(vec2 uv) {
			vec2 p = (vec2(uv.x, 1.0 - uv.y) - vec2(p_x, p_y)) * u_resolution;
			p = rot2(p, -p_turn);
			vec2 half_size = max(vec2(p_width, p_height) * u_resolution * 0.5, vec2(0.5));
			float smallest = min(half_size.x, half_size.y);
			float edge = p_shape < 0.5
				? (length(p / half_size) - 1.0) * smallest
				: max(abs(p.x) - half_size.x, abs(p.y) - half_size.y);
			float soft = max(1.0, p_soft * smallest);
			return 1.0 - smoothstep(-soft * 0.5, soft * 0.5, edge);
		}
		vec4 blurred(vec2 uv, vec2 along) {
			float reach = (0.008 + 0.07 * p_amount) * u_resolution.y;
			vec4 sum = vec4(0.0);
			float weights = 0.0;
			for (int i = -20; i <= 20; i++) {
				float t = float(i) / 20.0;
				float weight = exp(-4.5 * t * t);
				vec4 c = tex(uv + along * t * reach / u_resolution);
				sum += vec4(c.rgb * c.a, c.a) * weight;
				weights += weight;
			}
			sum /= weights;
			return sum.a > 0.0 ? vec4(sum.rgb / sum.a, sum.a) : sum;
		}
		vec4 effect(vec2 uv) {
			if (p_look < 0.5 && u_pass == 0) return blurred(uv, vec2(1.0, 0.0));
			if (u_pass == 0) return tex(uv);
			vec4 before = orig(uv);
			float cover = inside(uv);
			if (cover <= 0.0) return before;
			vec4 hidden = vec4(0.0, 0.0, 0.0, 1.0);
			if (p_look < 0.5) hidden = blurred(uv, vec2(0.0, 1.0));
			else if (p_look < 1.5) {
				float block = max(4.0, (0.01 + 0.08 * p_amount) * u_resolution.y);
				vec2 corner = floor(uv * u_resolution / block) * block;
				hidden = vec4(0.0);
				for (int i = 0; i < 16; i++) {
					vec2 spot = (vec2(float(i & 3), float(i >> 2)) + 0.5) / 4.0;
					hidden += tex((corner + spot * block) / u_resolution) / 16.0;
				}
			}
			return mix(before, hidden, cover);
		}`,
	}),
	proEffect({
		type: "noise",
		name: "Noise",
		category: NOISE,
		keywords: ["grain", "static", "dirty", "texture", "random"],
		params: [
			num("amount", "Amount", 25, 0, 100),
			num("size", "Size", 20, 0, 100),
			num("chroma", "Colour noise", 0, 0, 100),
			bool("animate", "Animate", true),
		],
		shader: `
		vec3 grain3(vec2 cell, vec2 seed) {
			vec3 n;
			for (int k = 0; k < 3; k++) {
				float o = float(k) * 31.7;
				n[k] = (hash12(cell + seed + o) + hash12(cell + seed + o + 19.1) + hash12(cell + seed + o + 47.7)) / 3.0 - 0.5;
			}
			return n;
		}
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			float cell = 1.0 + p_size * 6.0;
			vec2 p = uv * u_resolution / (cell * u_resolution.y / 1080.0);
			float frame = p_animate > 0.5 ? floor(u_time * 24.0) : 0.0;
			vec2 seed = vec2(frame * 7.13, frame * 3.71);
			vec2 i = floor(p), f = fract(p);
			vec3 hard = grain3(i, seed);
			f = f * f * (3.0 - 2.0 * f);
			vec3 soft = mix(mix(grain3(i, seed), grain3(i + vec2(1, 0), seed), f.x),
				mix(grain3(i + vec2(0, 1), seed), grain3(i + vec2(1, 1), seed), f.x), f.y) * 1.7;
			vec3 n = mix(hard, soft, smoothstep(1.2, 2.2, cell));
			n = mix(vec3(n.r), n, p_chroma);
			c.rgb += n * p_amount * 0.9;
			return c;
		}`,
	}),
	proEffect({
		type: "film-grain-pro",
		name: "Film grain (pro)",
		category: NOISE,
		keywords: ["grain", "35mm", "16mm", "analog", "emulsion", "cinema"],
		params: [
			num("amount", "Amount", 35, 0, 100),
			num("size", "Grain size", 30, 0, 100),
			num("rough", "Roughness", 50, 0, 100),
			num("shadows", "Shadows", 70, 0, 100),
			num("highlights", "Highlights", 40, 0, 100),
			num("chroma", "Colour", 15, 0, 100),
		],
		shader: `
		float g1(vec2 p, float seed) {
			return (hash12(p + seed) + hash12(p + seed + 13.7) + hash12(p + seed + 29.3)) / 3.0 - 0.5;
		}
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			float cell = 0.8 + p_size * 4.0;
			vec2 p = uv * u_resolution / (cell * u_resolution.y / 1080.0);
			float frame = floor(u_time * 24.0);
			vec2 i = floor(p), f = fract(p);
			f = f * f * (3.0 - 2.0 * f);
			vec3 n;
			for (int k = 0; k < 3; k++) {
				float s = frame * 11.3 + float(k) * 37.1;
				float hard = g1(i, s);
				float soft = mix(mix(g1(i, s), g1(i + vec2(1, 0), s), f.x), mix(g1(i + vec2(0, 1), s), g1(i + vec2(1, 1), s), f.x), f.y) * 1.7;
				n[k] = mix(soft, hard, p_rough);
			}
			n = mix(vec3(n.r), n, p_chroma);
			float l = clamp(luma(c.rgb), 0.0, 1.0);
			// Grain shows most in the mid-tones and fades into pure black and white.
			float response = mix(p_shadows, p_highlights, l) * (0.25 + 3.0 * l * (1.0 - l));
			c.rgb += n * p_amount * response * 1.4;
			return c;
		}`,
	}),
	proEffect({
		type: "denoise",
		name: "Denoise",
		category: NOISE,
		keywords: ["clean", "smooth", "noise reduction", "bilateral", "grain"],
		params: [
			num("strength", "Strength", 50, 0, 100),
			num("radius", "Radius", 3, 1, 10, { scale: 1 }),
			num("detail", "Keep detail", 50, 0, 100),
		],
		sample: { strength: 80, radius: 4, detail: 40 },
		shader: `
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			vec2 px = px1080() * p_radius;
			float sigma = mix(0.30, 0.03, p_detail) * (0.4 + p_strength);
			vec3 sum = c.rgb;
			float total = 1.0;
			for (int ring = 1; ring <= 3; ring++) {
				float r = float(ring) / 3.0;
				for (int i = 0; i < 8; i++) {
					float a = float(i) * 0.785398 + float(ring) * 0.39;
					vec4 s = tex(uv + vec2(cos(a), sin(a)) * px * r);
					vec3 d = s.rgb - c.rgb;
					float w = exp(-dot(d, d) / (2.0 * sigma * sigma)) * (1.2 - 0.5 * r);
					sum += s.rgb * w;
					total += w;
				}
			}
			c.rgb = mix(c.rgb, sum / total, clamp(p_strength * 1.25, 0.0, 1.0));
			return c;
		}`,
	}),
	proEffect({
		type: "despeckle",
		name: "Despeckle",
		category: NOISE,
		keywords: ["median", "dust", "dead pixels", "salt", "pepper", "clean"],
		params: [num("amount", "Amount", 100, 0, 100)],
		shader: `
		#define S2(a, b) temp = a; a = min(a, b); b = max(temp, b);
		#define MN3(a, b, c) S2(a, b); S2(a, c);
		#define MX3(a, b, c) S2(b, c); S2(a, c);
		#define MNMX3(a, b, c) MX3(a, b, c); S2(a, b);
		#define MNMX4(a, b, c, d) S2(a, b); S2(c, d); S2(a, c); S2(b, d);
		#define MNMX5(a, b, c, d, e) S2(a, b); S2(c, d); MN3(a, c, e); MX3(b, d, e);
		#define MNMX6(a, b, c, d, e, f) S2(a, d); S2(b, e); S2(c, f); MN3(a, b, c); MX3(d, e, f);
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			vec2 px = 1.0 / u_resolution; // the neighbours are real pixels, whatever the size
			vec3 v0 = tex(uv + px * vec2(-1, -1)).rgb, v1 = tex(uv + px * vec2(0, -1)).rgb, v2 = tex(uv + px * vec2(1, -1)).rgb;
			vec3 v3 = tex(uv + px * vec2(-1, 0)).rgb, v4 = c.rgb, v5 = tex(uv + px * vec2(1, 0)).rgb;
			vec3 v6 = tex(uv + px * vec2(-1, 1)).rgb, v7 = tex(uv + px * vec2(0, 1)).rgb, v8 = tex(uv + px * vec2(1, 1)).rgb;
			vec3 temp;
			MNMX6(v0, v1, v2, v3, v4, v5);
			MNMX5(v1, v2, v3, v4, v6);
			MNMX4(v2, v3, v4, v7);
			MNMX3(v3, v4, v8);
			c.rgb = mix(c.rgb, v4, p_amount);
			return c;
		}`,
	}),

	// ------------------------------------------------------------ blur etc.
	proEffect({
		type: "blur-smooth",
		name: "Smooth blur",
		category: BLUR,
		keywords: ["gaussian", "soft", "defocus", "hq", "background"],
		passes: 2,
		params: [num("radius", "Radius", 20, 0, 100, { scale: 1 })],
		shader: `${GAUSS}
		vec4 effect(vec2 uv) {
			float sigma = p_radius * 0.5;
			vec4 b = gauss(uv, u_pass == 0 ? vec2(1.0, 0.0) : vec2(0.0, 1.0), sigma);
			return unpremul(b);
		}`,
	}),
	proEffect({
		type: "blur-motion",
		name: "Motion blur",
		category: BLUR,
		keywords: ["directional", "streak", "speed", "whip", "smear"],
		params: [
			num("angle", "Angle", 0, -180, 180, { scale: 1 }),
			num("length", "Length", 30, 0, 200, { scale: 1 }),
		],
		sample: { angle: 20, length: 60 },
		shader: `
		vec4 effect(vec2 uv) {
			vec2 dir = vec2(cos(radians(p_angle)), sin(radians(p_angle))) * p_length * px1080();
			float jitter = hash12(gl_FragCoord.xy) / 32.0;
			vec4 acc = vec4(0.0);
			for (int i = 0; i < 32; i++) {
				float t = (float(i) + 0.5) / 32.0 - 0.5 + jitter - 0.5 / 32.0;
				acc += texture(u_image, clamp(uv + dir * t, 0.0, 1.0));
			}
			acc /= 32.0;
			return acc.a > 0.0 ? vec4(acc.rgb / acc.a, acc.a) : acc;
		}`,
	}),
	proEffect({
		type: "blur-radial",
		name: "Radial blur",
		category: BLUR,
		keywords: ["zoom", "spin", "twist", "speed", "burst"],
		params: [
			choice("mode", "Type", "zoom", [["zoom", "Zoom"], ["spin", "Spin"]]),
			num("amount", "Amount", 35, 0, 100),
			num("cx", "Centre X", 50, 0, 100),
			num("cy", "Centre Y", 50, 0, 100),
		],
		sample: { mode: "zoom", amount: 50, cx: 50, cy: 50 },
		shader: `
		vec4 effect(vec2 uv) {
			vec2 centre = vec2(p_cx, 1.0 - p_cy);
			float aspect = u_resolution.x / u_resolution.y;
			float jitter = hash12(gl_FragCoord.xy) / 32.0;
			vec4 acc = vec4(0.0);
			for (int i = 0; i < 32; i++) {
				float t = (float(i) + 0.5) / 32.0 - 0.5 + jitter - 0.5 / 32.0;
				vec2 p;
				if (p_mode < 0.5) {
					p = centre + (uv - centre) * (1.0 - t * p_amount * 0.5);
				} else {
					vec2 d = (uv - centre) * vec2(aspect, 1.0);
					d = rot2(d, t * p_amount * 0.5);
					p = centre + d / vec2(aspect, 1.0);
				}
				acc += texture(u_image, clamp(p, 0.0, 1.0));
			}
			acc /= 32.0;
			return acc.a > 0.0 ? vec4(acc.rgb / acc.a, acc.a) : acc;
		}`,
	}),
	proEffect({
		type: "unsharp",
		name: "Unsharp mask",
		category: BLUR,
		keywords: ["sharpen", "detail", "clarity", "crisp", "texture"],
		passes: 2,
		params: [
			num("amount", "Amount", 100, 0, 400),
			num("radius", "Radius", 3, 1, 30, { scale: 1 }),
			num("threshold", "Threshold", 0, 0, 100),
		],
		sample: { amount: 200, radius: 4, threshold: 0 },
		shader: `${GAUSS}
		vec4 effect(vec2 uv) {
			float sigma = p_radius * 0.5;
			if (u_pass == 0) return unpremul(gauss(uv, vec2(1.0, 0.0), sigma));
			vec4 blurred = unpremul(gauss(uv, vec2(0.0, 1.0), sigma));
			vec4 o = orig(uv);
			vec3 d = o.rgb - blurred.rgb;
			float strength = smoothstep(p_threshold * 0.2, p_threshold * 0.2 + 0.02, abs(luma(d)));
			o.rgb += d * p_amount * strength;
			return o;
		}`,
	}),
	proEffect({
		type: "bloom",
		name: "Bloom",
		category: STYLE,
		keywords: ["glow", "highlights", "dreamy", "halation", "light", "soft"],
		passes: 2,
		params: [
			num("threshold", "Threshold", 65, 0, 100),
			num("radius", "Radius", 40, 1, 100, { scale: 1 }),
			num("intensity", "Intensity", 60, 0, 200),
			color("tint", "Tint", "#ffffff"),
		],
		shader: `${GAUSS}
		vec4 effect(vec2 uv) {
			float sigma = p_radius * 0.5;
			if (u_pass == 0) {
				// Keep only the bright parts, then blur sideways.
				vec4 acc = vec4(0.0);
				float total = 0.0;
				float step1 = max(sigma * 3.0 / 16.0, 0.35);
				for (int i = -16; i <= 16; i++) {
					float x = float(i) * step1;
					float w = exp(-0.5 * (x * x) / max(sigma * sigma, 0.0001));
					vec4 s = unpremul(texture(u_image, clamp(uv + vec2(1.0, 0.0) * px1080() * x, 0.0, 1.0)));
					float bright = smoothstep(p_threshold, p_threshold + 0.2, max(s.r, max(s.g, s.b)));
					acc += vec4(s.rgb * bright * s.a, s.a) * w;
					total += w;
				}
				acc /= total;
				return acc.a > 0.0 ? vec4(acc.rgb / acc.a, acc.a) : acc;
			}
			vec4 glow = unpremul(gauss(uv, vec2(0.0, 1.0), sigma));
			vec4 o = orig(uv);
			vec3 add = glow.rgb * p_tint * p_intensity * 1.6;
			o.rgb = 1.0 - (1.0 - min(o.rgb, 1.0)) * (1.0 - min(add, 1.0));
			return o;
		}`,
	}),
	proEffect({
		type: "edges",
		name: "Find edges",
		category: STYLE,
		keywords: ["outline", "sketch", "sobel", "line art", "cartoon"],
		params: [
			num("strength", "Strength", 60, 0, 100),
			num("width", "Line width", 1, 1, 6, { scale: 1 }),
			num("keep", "Keep picture", 0, 0, 100),
			bool("invert", "Dark lines on white", false),
		],
		shader: `
		float lum(vec2 uv) { vec4 c = tex(uv); return luma(c.rgb); }
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			vec2 px = px1080() * p_width;
			float a = lum(uv + px * vec2(-1, -1)), b = lum(uv + px * vec2(0, -1)), d = lum(uv + px * vec2(1, -1));
			float e = lum(uv + px * vec2(-1, 0)), g = lum(uv + px * vec2(1, 0));
			float h = lum(uv + px * vec2(-1, 1)), i = lum(uv + px * vec2(0, 1)), j = lum(uv + px * vec2(1, 1));
			float gx = (d + 2.0 * g + j) - (a + 2.0 * e + h);
			float gy = (h + 2.0 * i + j) - (a + 2.0 * b + d);
			float edge = clamp(length(vec2(gx, gy)) * p_strength * 4.0, 0.0, 1.0);
			vec3 line = vec3(p_invert > 0.5 ? 1.0 - edge : edge);
			vec3 over = p_invert > 0.5 ? c.rgb * (1.0 - edge) : c.rgb + vec3(edge);
			c.rgb = mix(line, over, p_keep);
			return c;
		}`,
	}),
	proEffect({
		type: "emboss",
		name: "Emboss",
		category: STYLE,
		keywords: ["relief", "bump", "stone", "3d"],
		params: [
			num("angle", "Light angle", 135, 0, 360, { scale: 1 }),
			num("depth", "Depth", 50, 0, 100),
			num("keep", "Keep colour", 0, 0, 100),
		],
		shader: `
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			vec2 dir = vec2(cos(radians(p_angle)), sin(radians(p_angle))) * px1080();
			float d = luma(tex(uv + dir).rgb) - luma(tex(uv - dir).rgb);
			vec3 relief = vec3(0.5 + d * p_depth * 4.0);
			c.rgb = mix(relief, relief * c.rgb * 2.0, p_keep);
			return c;
		}`,
	}),
	proEffect({
		type: "posterize",
		name: "Posterize",
		category: STYLE,
		keywords: ["levels", "poster", "flat", "limited colours", "pop art"],
		params: [num("levels", "Levels", 5, 2, 32, { scale: 1 })],
		shader: `
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			float n = max(2.0, floor(p_levels + 0.5));
			c.rgb = floor(clamp(c.rgb, 0.0, 1.0) * (n - 1.0) + 0.5) / (n - 1.0);
			return c;
		}`,
	}),
	proEffect({
		type: "threshold",
		name: "Threshold",
		category: STYLE,
		keywords: ["black and white", "high contrast", "stencil", "silhouette", "1-bit"],
		params: [
			num("level", "Level", 50, 0, 100),
			num("softness", "Softness", 3, 0, 50),
		],
		shader: `
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			float v = smoothstep(p_level - p_softness, p_level + p_softness + 0.001, luma(c.rgb));
			c.rgb = vec3(v);
			return c;
		}`,
	}),

	// -------------------------------------------------------------- distort
	proEffect({
		type: "lens-distortion",
		name: "Lens distortion",
		category: DISTORT,
		keywords: ["barrel", "pincushion", "fisheye", "wide angle", "correct"],
		params: [
			num("amount", "Amount", 30, -100, 100),
			bool("fit", "Fill the frame", true),
		],
		shader: `
		vec4 effect(vec2 uv) {
			float aspect = u_resolution.x / u_resolution.y;
			vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
			float k = p_amount * 0.6;
			float cornerR2 = (aspect * aspect + 1.0) * 0.25;
			float fit = (p_fit > 0.5 && k > 0.0) ? 1.0 / (1.0 + k * cornerR2) : 1.0;
			p *= fit;
			p *= 1.0 + k * dot(p, p);
			vec2 q = p / vec2(aspect, 1.0) + 0.5;
			if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return vec4(0.0);
			return tex(q);
		}`,
	}),
	proEffect({
		type: "chromatic-aberration",
		name: "Chromatic aberration",
		category: DISTORT,
		keywords: ["lens", "fringe", "color split", "prism", "cheap lens"],
		params: [
			num("amount", "Amount", 35, 0, 100),
			num("centre", "Keep centre sharp", 70, 0, 100),
		],
		shader: `
		vec4 effect(vec2 uv) {
			vec2 d = uv - 0.5;
			float r = length(d * vec2(u_resolution.x / u_resolution.y, 1.0));
			float scale = p_amount * 0.04 * mix(1.0, smoothstep(0.0, 0.8, r), p_centre);
			vec3 acc = vec3(0.0);
			vec3 wsum = vec3(0.0);
			float alpha = 0.0;
			for (int i = 0; i < 9; i++) {
				float t = float(i) / 8.0;
				vec3 w = clamp(vec3(1.5 - abs(t * 4.0 - 3.0), 1.5 - abs(t * 4.0 - 2.0), 1.5 - abs(t * 4.0 - 1.0)), 0.0, 1.0);
				vec4 s = tex(uv + d * scale * (t - 0.5) * 2.0);
				acc += s.rgb * w;
				wsum += w;
				alpha += s.a;
			}
			return vec4(acc / wsum, alpha / 9.0);
		}`,
	}),
	proEffect({
		type: "wave-warp",
		name: "Wave warp",
		category: DISTORT,
		keywords: ["ripple", "water", "heat", "wobble", "sine"],
		params: [
			num("amount", "Amount", 30, 0, 100),
			num("size", "Wave size", 40, 1, 100),
			num("speed", "Speed", 40, 0, 100),
			num("angle", "Direction", 0, 0, 180, { scale: 1 }),
		],
		sample: { amount: 40, size: 40, speed: 40, angle: 0 },
		shader: `
		vec4 effect(vec2 uv) {
			float aspect = u_resolution.x / u_resolution.y;
			vec2 axis = vec2(cos(radians(p_angle)), sin(radians(p_angle)));
			vec2 across = vec2(-axis.y, axis.x);
			float along = dot((uv - 0.5) * vec2(aspect, 1.0), axis);
			float freq = 6.28318 / (0.02 + p_size * 0.5);
			float wave = sin(along * freq + u_time * p_speed * 8.0);
			vec2 off = across * wave * p_amount * 0.04 / vec2(aspect, 1.0);
			return tex(uv + off);
		}`,
	}),
	proEffect({
		type: "twirl",
		name: "Twirl",
		category: DISTORT,
		keywords: ["swirl", "spin", "vortex", "whirl"],
		params: [
			num("angle", "Angle", 180, -720, 720, { scale: 1 }),
			num("radius", "Radius", 50, 1, 100),
			num("cx", "Centre X", 50, 0, 100),
			num("cy", "Centre Y", 50, 0, 100),
		],
		shader: `
		vec4 effect(vec2 uv) {
			float aspect = u_resolution.x / u_resolution.y;
			vec2 centre = vec2(p_cx, 1.0 - p_cy);
			vec2 d = (uv - centre) * vec2(aspect, 1.0);
			float r = length(d) / max(p_radius, 0.01);
			float k = pow(max(1.0 - r, 0.0), 2.0);
			d = rot2(d, radians(p_angle) * k);
			return tex(centre + d / vec2(aspect, 1.0));
		}`,
	}),
	proEffect({
		type: "bulge",
		name: "Bulge",
		category: DISTORT,
		keywords: ["pinch", "magnify", "fisheye", "squeeze", "funny"],
		params: [
			num("amount", "Amount", 50, -100, 100),
			num("radius", "Radius", 50, 1, 100),
			num("cx", "Centre X", 50, 0, 100),
			num("cy", "Centre Y", 50, 0, 100),
		],
		shader: `
		vec4 effect(vec2 uv) {
			float aspect = u_resolution.x / u_resolution.y;
			vec2 centre = vec2(p_cx, 1.0 - p_cy);
			vec2 d = (uv - centre) * vec2(aspect, 1.0);
			float r = length(d) / max(p_radius, 0.01);
			float k = r < 1.0 ? pow(r, 1.0 + p_amount * 1.2) / max(r, 0.0001) : 1.0;
			return tex(centre + d * k / vec2(aspect, 1.0));
		}`,
	}),
	proEffect({
		type: "kaleidoscope",
		name: "Kaleidoscope",
		category: DISTORT,
		keywords: ["mirror", "symmetry", "pattern", "mandala", "psychedelic"],
		params: [
			num("segments", "Segments", 6, 2, 16, { scale: 1 }),
			num("angle", "Rotation", 0, -180, 180, { scale: 1 }),
			num("zoom", "Zoom", 100, 20, 300),
			num("spin", "Spin speed", 0, -100, 100),
		],
		shader: `
		vec4 effect(vec2 uv) {
			float aspect = u_resolution.x / u_resolution.y;
			vec2 d = (uv - 0.5) * vec2(aspect, 1.0) / max(p_zoom, 0.05);
			float a = atan(d.y, d.x) + radians(p_angle) + u_time * p_spin * 2.0;
			float r = length(d);
			float seg = 6.28318 / floor(p_segments + 0.5);
			a = abs(mod(a + seg * 0.5, seg) - seg * 0.5);
			vec2 q = vec2(cos(a), sin(a)) * r;
			return tex(q / vec2(aspect, 1.0) + 0.5);
		}`,
	}),
	proEffect({
		type: "clouds",
		name: "Fractal noise",
		category: NOISE,
		keywords: ["clouds", "smoke", "fog", "mist", "texture", "atmosphere", "overlay"],
		params: [
			choice("blend", "Blend", "screen", [
				["screen", "Screen"],
				["add", "Add"],
				["overlay", "Overlay"],
				["multiply", "Multiply"],
				["softlight", "Soft light"],
			]),
			num("amount", "Amount", 50, 0, 100),
			num("scale", "Scale", 40, 1, 100),
			num("detail", "Detail", 5, 1, 8, { scale: 1 }),
			num("speed", "Drift speed", 20, 0, 100),
			num("contrast", "Contrast", 40, 0, 100),
		],
		shader: `
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			float aspect = u_resolution.x / u_resolution.y;
			vec2 p = (uv - 0.5) * vec2(aspect, 1.0) * (1.0 + (1.0 - p_scale) * 12.0);
			p += vec2(u_time * p_speed * 0.6, u_time * p_speed * 0.25);
			float n = fbm(p, int(p_detail + 0.5));
			n = clamp((n - 0.5) * (1.0 + p_contrast * 4.0) + 0.5, 0.0, 1.0);
			vec3 layer = vec3(n);
			vec3 b;
			if (p_blend < 0.5) b = 1.0 - (1.0 - c.rgb) * (1.0 - layer);
			else if (p_blend < 1.5) b = c.rgb + layer;
			else if (p_blend < 2.5) b = mix(2.0 * c.rgb * layer, 1.0 - 2.0 * (1.0 - c.rgb) * (1.0 - layer), step(0.5, c.rgb));
			else if (p_blend < 3.5) b = c.rgb * layer * 2.0;
			else b = mix(2.0 * c.rgb * layer + c.rgb * c.rgb * (1.0 - 2.0 * layer), sqrt(c.rgb) * (2.0 * layer - 1.0) + 2.0 * c.rgb * (1.0 - layer), step(0.5, layer));
			c.rgb = mix(c.rgb, b, p_amount);
			return c;
		}`,
	}),

	// -------------------------------------------------------------- keying
	proEffect({
		type: "chroma-key",
		name: "Chroma key",
		category: KEY,
		keywords: ["green screen", "blue screen", "remove background", "matte", "greenscreen"],
		params: [
			color("key", "Key colour", "#00b140"),
			num("similarity", "Similarity", 40, 0, 100),
			num("smoothness", "Smoothness", 15, 0, 100),
			num("spill", "Spill removal", 60, 0, 100),
			num("choke", "Edge shrink", 0, -5, 5, { scale: 1 }),
			bool("matte", "Show matte", false),
		],
		sample: { key: "#00b140", similarity: 40, smoothness: 15, spill: 60, choke: 0, matte: false },
		shader: `
		vec2 cbcr(vec3 c) { return vec2(-0.169 * c.r - 0.331 * c.g + 0.5 * c.b, 0.5 * c.r - 0.419 * c.g - 0.081 * c.b); }
		float keyAlpha(vec2 uv) {
			vec4 s = tex(uv);
			float d = distance(cbcr(s.rgb), cbcr(p_key));
			// Very dark pixels have almost no colour, so they can't be told from the screen: keep them.
			float lowChroma = smoothstep(0.0, 0.06, length(cbcr(s.rgb)));
			float a = smoothstep(p_similarity * 0.55, p_similarity * 0.55 + p_smoothness * 0.5 + 0.002, d);
			return mix(1.0, a, lowChroma) * s.a;
		}
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			float a = keyAlpha(uv);
			float radius = abs(p_choke);
			if (radius > 0.01) {
				vec2 px = px1080() * radius;
				float m = a;
				for (int i = 0; i < 8; i++) {
					float ang = float(i) * 0.785398;
					float n = keyAlpha(uv + vec2(cos(ang), sin(ang)) * px);
					m = p_choke > 0.0 ? min(m, n) : max(m, n);
				}
				a = mix(a, m, 1.0);
			}
			// Take the key colour's tint out of what is left.
			float k = p_key.g >= p_key.r && p_key.g >= p_key.b ? 1.0 : (p_key.b >= p_key.r ? 2.0 : 0.0);
			vec3 rgb = c.rgb;
			float others = k < 0.5 ? (rgb.g + rgb.b) * 0.5 : (k < 1.5 ? (rgb.r + rgb.b) * 0.5 : (rgb.r + rgb.g) * 0.5);
			float own = k < 0.5 ? rgb.r : (k < 1.5 ? rgb.g : rgb.b);
			float spill = max(0.0, own - others) * p_spill;
			if (k < 0.5) rgb.r -= spill; else if (k < 1.5) rgb.g -= spill; else rgb.b -= spill;
			rgb += vec3(spill * 0.25);
			if (p_matte > 0.5) return vec4(vec3(a), 1.0);
			return vec4(rgb, a);
		}`,
	}),
	proEffect({
		type: "luma-key",
		name: "Luma key",
		category: KEY,
		keywords: ["remove black", "remove white", "brightness key", "matte", "overlay"],
		params: [
			num("threshold", "Threshold", 20, 0, 100),
			num("softness", "Softness", 15, 0, 100),
			bool("invert", "Remove the bright parts", false),
		],
		sample: { threshold: 40, softness: 15, invert: false },
		shader: `
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			float a = smoothstep(p_threshold, p_threshold + p_softness + 0.002, luma(c.rgb));
			if (p_invert > 0.5) a = 1.0 - a;
			return vec4(c.rgb, c.a * a);
		}`,
	}),
];
