// Effects that run in fx-renderer. Each shader defines `vec4 effect(vec2 uv)`;
// the numbers from `uniforms` arrive as u_a to u_d. Sizes are relative to a
// 1080-pixel-high picture so a look is the same at any resolution.

import type { EffectDefinition } from "@/effects/types";
import type { ParamDefinition, ParamValues } from "@/params";

function slider(
	key: string,
	label: string,
	value: number,
	min = 0,
	max = 100,
): ParamDefinition {
	return { key, label, type: "number", default: value, min, max, step: 1 };
}

const read = (params: ParamValues, key: string, fallback: number) => {
	const value = Number(params[key]);
	return Number.isFinite(value) ? value : fallback;
};

function effect({
	type,
	name,
	keywords,
	params,
	shader,
}: {
	type: string;
	name: string;
	keywords: string[];
	params: ParamDefinition[];
	shader: string;
}): EffectDefinition {
	return {
		type,
		name,
		keywords,
		params,
		renderer: {
			passes: [],
			gpu: {
				shader,
				// Every slider is -100..100 or 0..100; shaders get it as -1..1.
				uniforms: (values) =>
					params.map(
						(param) =>
							read(values, param.key, Number(param.default)) / 100,
					),
			},
		},
	};
}

const intensity = (value: number) => [slider("intensity", "Intensity", value)];

export const gpuEffectDefinitions: EffectDefinition[] = [
	effect({
		type: "color-adjust",
		name: "Color adjust",
		keywords: ["brightness", "contrast", "saturation", "temperature", "grade"],
		params: [
			slider("brightness", "Brightness", 0, -100, 100),
			slider("contrast", "Contrast", 0, -100, 100),
			slider("saturation", "Saturation", 0, -100, 100),
			slider("temperature", "Temperature", 0, -100, 100),
		],
		shader: `vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			c.rgb += u_a * 0.5;
			c.rgb = (c.rgb - 0.5) * (1.0 + u_b) + 0.5;
			c.rgb = saturate3(c.rgb, 1.0 + u_c);
			c.rgb += vec3(0.12, 0.02, -0.12) * u_d;
			return c;
		}`,
	}),
	effect({
		type: "black-white",
		name: "Black & white",
		keywords: ["mono", "grayscale", "noir"],
		params: intensity(100),
		shader: `vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			float g = (luma(c.rgb) - 0.5) * 1.12 + 0.5;
			c.rgb = mix(c.rgb, vec3(g), u_a);
			return c;
		}`,
	}),
	effect({
		type: "sepia",
		name: "Sepia",
		keywords: ["brown", "retro", "old"],
		params: intensity(80),
		shader: `vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			vec3 s = vec3(
				dot(c.rgb, vec3(0.393, 0.769, 0.189)),
				dot(c.rgb, vec3(0.349, 0.686, 0.168)),
				dot(c.rgb, vec3(0.272, 0.534, 0.131)));
			c.rgb = mix(c.rgb, s, u_a);
			return c;
		}`,
	}),
	effect({
		type: "vintage",
		name: "Vintage film",
		keywords: ["retro", "film", "faded"],
		params: intensity(70),
		shader: `vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			vec3 v = saturate3(c.rgb, 0.72) * 0.86 + vec3(0.11, 0.08, 0.06);
			v *= vec3(1.07, 1.0, 0.88);
			v *= 1.0 - 0.55 * smoothstep(0.35, 0.8, distance(uv, vec2(0.5)));
			v += (hash(uv * u_resolution + fract(u_time) * 91.0) - 0.5) * 0.09;
			c.rgb = mix(c.rgb, v, u_a);
			return c;
		}`,
	}),
	effect({
		type: "cinematic",
		name: "Cinematic",
		keywords: ["teal", "orange", "movie", "grade"],
		params: intensity(70),
		shader: `vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			float l = luma(c.rgb);
			vec3 tone = mix(vec3(-0.07, 0.04, 0.11), vec3(0.12, 0.03, -0.09), smoothstep(0.2, 0.8, l));
			vec3 g = (c.rgb + tone - 0.5) * 1.14 + 0.5;
			c.rgb = mix(c.rgb, g, u_a);
			return c;
		}`,
	}),
	effect({
		type: "vivid",
		name: "Vivid",
		keywords: ["pop", "saturation", "punchy"],
		params: intensity(60),
		shader: `vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			vec3 v = saturate3(c.rgb, 1.55);
			v = mix(v, v * v * (3.0 - 2.0 * v), 0.6);
			c.rgb = mix(c.rgb, v, u_a);
			return c;
		}`,
	}),
	effect({
		type: "warm",
		name: "Warm",
		keywords: ["golden", "sunset", "temperature"],
		params: intensity(60),
		shader: `vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			c.rgb += vec3(0.16, 0.05, -0.12) * u_a;
			return c;
		}`,
	}),
	effect({
		type: "cool",
		name: "Cool",
		keywords: ["blue", "cold", "temperature"],
		params: intensity(60),
		shader: `vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			c.rgb += vec3(-0.12, 0.01, 0.17) * u_a;
			return c;
		}`,
	}),
	effect({
		type: "duotone",
		name: "Duotone",
		keywords: ["two", "tone", "aqua", "poster"],
		params: intensity(90),
		shader: `vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			vec3 d = mix(vec3(0.07, 0.05, 0.35), vec3(0.45, 1.0, 0.9), smoothstep(0.05, 0.95, luma(c.rgb)));
			c.rgb = mix(c.rgb, d, u_a);
			return c;
		}`,
	}),
	effect({
		type: "invert",
		name: "Invert",
		keywords: ["negative"],
		params: intensity(100),
		shader: `vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			c.rgb = mix(c.rgb, 1.0 - c.rgb, u_a);
			return c;
		}`,
	}),
	effect({
		type: "vignette",
		name: "Vignette",
		keywords: ["dark", "edges", "focus"],
		params: intensity(65),
		shader: `vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			c.rgb *= 1.0 - u_a * smoothstep(0.25, 0.75, distance(uv, vec2(0.5)));
			return c;
		}`,
	}),
	effect({
		type: "film-grain",
		name: "Film grain",
		keywords: ["noise", "analog", "texture"],
		params: intensity(45),
		shader: `vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			vec2 cell = floor(uv * u_resolution / max(1.0, u_resolution.y / 720.0));
			c.rgb += (hash(cell + fract(u_time * 7.31) * 173.0) - 0.5) * 0.45 * u_a;
			return c;
		}`,
	}),
	effect({
		type: "vhs",
		name: "VHS",
		keywords: ["tape", "retro", "camcorder", "90s"],
		params: intensity(65),
		shader: `vec4 effect(vec2 uv) {
			float line = floor(uv.y * 240.0);
			float jitter = (hash(vec2(line, floor(u_time * 24.0))) - 0.5) * 0.008;
			float band = smoothstep(0.06, 0.0, abs(uv.y - fract(u_time * 0.17)));
			vec2 p = uv + vec2((jitter + band * 0.025) * u_a, 0.0);
			float shift = 0.007 * u_a;
			vec4 c = tex(p);
			c.r = mix(c.r, tex(p + vec2(shift, 0.0)).r, 0.9);
			c.b = mix(c.b, tex(p - vec2(shift, 0.0)).b, 0.9);
			c.rgb = mix(c.rgb, saturate3(c.rgb, 0.75) * 0.94 + 0.04, u_a);
			c.rgb *= 1.0 - u_a * 0.14 * step(0.5, fract(uv.y * 270.0));
			c.rgb += (hash(uv * u_resolution + fract(u_time) * 57.0) - 0.5) * 0.16 * u_a;
			return c;
		}`,
	}),
	effect({
		type: "glitch",
		name: "Glitch",
		keywords: ["digital", "error", "distort"],
		params: intensity(55),
		shader: `vec4 effect(vec2 uv) {
			float beat = floor(u_time * 12.0);
			float row = floor(uv.y * 18.0);
			float on = step(0.68, hash(vec2(row, beat)));
			float push = (hash(vec2(beat, row)) - 0.5) * 0.22 * u_a * on;
			vec2 p = uv + vec2(push, 0.0);
			float split = 0.012 * u_a * (0.4 + on);
			vec4 c = tex(p);
			c.r = tex(p + vec2(split, 0.0)).r;
			c.b = tex(p - vec2(split, 0.0)).b;
			return c;
		}`,
	}),
	effect({
		type: "rgb-split",
		name: "RGB split",
		keywords: ["chromatic", "aberration", "3d"],
		params: intensity(40),
		shader: `vec4 effect(vec2 uv) {
			vec2 d = (uv - 0.5) * 0.05 * u_a + vec2(0.006 * u_a, 0.0);
			vec4 c = tex(uv);
			c.r = tex(uv + d).r;
			c.b = tex(uv - d).b;
			return c;
		}`,
	}),
	effect({
		type: "pixelate",
		name: "Pixelate",
		keywords: ["mosaic", "censor", "8-bit"],
		params: [slider("size", "Block size", 30)],
		shader: `vec4 effect(vec2 uv) {
			float block = max(1.0, u_a * 80.0 * u_resolution.y / 1080.0);
			vec2 cells = u_resolution / block;
			return tex((floor(uv * cells) + 0.5) / cells);
		}`,
	}),
	effect({
		type: "sharpen",
		name: "Sharpen",
		keywords: ["crisp", "detail", "clarity"],
		params: intensity(50),
		shader: `vec4 effect(vec2 uv) {
			vec2 px = vec2(1.0) / u_resolution * max(1.0, u_resolution.y / 1080.0);
			vec4 c = tex(uv);
			vec3 around = tex(uv + vec2(px.x, 0.0)).rgb + tex(uv - vec2(px.x, 0.0)).rgb
				+ tex(uv + vec2(0.0, px.y)).rgb + tex(uv - vec2(0.0, px.y)).rgb;
			c.rgb += (c.rgb * 4.0 - around) * 0.7 * u_a;
			return c;
		}`,
	}),
	effect({
		type: "glow",
		name: "Dreamy glow",
		keywords: ["bloom", "soft", "aero", "light"],
		params: intensity(55),
		shader: `vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			vec3 sum = vec3(0.0);
			for (int i = 0; i < 24; i++) {
				float angle = float(i) * 2.39996;
				float radius = sqrt((float(i) + 0.5) / 24.0) * 0.035;
				vec2 off = vec2(cos(angle) * u_resolution.y / u_resolution.x, sin(angle)) * radius;
				vec3 s = tex(uv + off).rgb;
				sum += s * smoothstep(0.45, 0.95, luma(s));
			}
			c.rgb = 1.0 - (1.0 - c.rgb) * (1.0 - sum / 24.0 * 2.4 * u_a);
			return c;
		}`,
	}),
	effect({
		type: "light-leak",
		name: "Light leak",
		keywords: ["flare", "warm", "film", "sun"],
		params: intensity(60),
		shader: `vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			vec2 a = vec2(0.15 + 0.18 * sin(u_time * 0.7), 0.75 + 0.12 * cos(u_time * 0.9));
			vec2 b = vec2(0.9 + 0.1 * cos(u_time * 0.5), 0.2 + 0.2 * sin(u_time * 0.6));
			vec3 leak = vec3(1.0, 0.45, 0.12) * smoothstep(0.75, 0.0, distance(uv, a))
				+ vec3(1.0, 0.18, 0.45) * smoothstep(0.65, 0.0, distance(uv, b)) * 0.8;
			c.rgb = 1.0 - (1.0 - c.rgb) * (1.0 - leak * u_a);
			return c;
		}`,
	}),
	effect({
		type: "crt",
		name: "Old TV",
		keywords: ["scanlines", "crt", "monitor", "retro"],
		params: intensity(70),
		shader: `vec4 effect(vec2 uv) {
			vec2 p = uv - 0.5;
			p *= 1.0 + dot(p, p) * 0.22 * u_a;
			p += 0.5;
			if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) return vec4(0.0, 0.0, 0.0, tex(uv).a);
			vec4 c = tex(p);
			c.rgb *= 1.0 - u_a * 0.3 * step(0.5, fract(p.y * 220.0));
			c.rgb *= 1.0 + 0.08 * u_a * sin(u_time * 50.0);
			c.rgb *= 1.0 - u_a * 0.6 * smoothstep(0.4, 0.75, distance(uv, vec2(0.5)));
			return c;
		}`,
	}),
	effect({
		type: "halftone",
		name: "Halftone",
		keywords: ["dots", "comic", "print"],
		params: [slider("size", "Dot size", 35)],
		shader: `vec4 effect(vec2 uv) {
			float cell = max(4.0, u_a * 40.0 * u_resolution.y / 1080.0);
			vec2 px = uv * u_resolution;
			vec2 centre = (floor(px / cell) + 0.5) * cell;
			vec4 c = tex(centre / u_resolution);
			float radius = sqrt(luma(c.rgb)) * cell * 0.7;
			float dotMask = smoothstep(radius + 0.8, radius - 0.8, distance(px, centre));
			return vec4(mix(vec3(0.04), c.rgb * 1.25, dotMask), c.a);
		}`,
	}),
	effect({
		type: "mirror",
		name: "Mirror",
		keywords: ["reflect", "symmetry"],
		params: [slider("position", "Axis", 50, 5, 95)],
		shader: `vec4 effect(vec2 uv) {
			vec2 p = uv;
			if (p.x > u_a) p.x = u_a - (p.x - u_a);
			return tex(p);
		}`,
	}),
	effect({
		type: "shake",
		name: "Camera shake",
		keywords: ["handheld", "impact", "beat"],
		params: [slider("intensity", "Intensity", 40), slider("speed", "Speed", 50)],
		shader: `vec4 effect(vec2 uv) {
			float t = u_time * (6.0 + u_b * 30.0);
			vec2 off = vec2(sin(t * 1.7) + sin(t * 3.1) * 0.5, cos(t * 2.3) + sin(t * 4.1) * 0.5) * 0.014 * u_a;
			vec2 p = (uv - 0.5) * (1.0 - 0.06 * u_a) + 0.5 + off;
			return tex(p);
		}`,
	}),
	effect({
		type: "zoom-pulse",
		name: "Zoom pulse",
		keywords: ["beat", "bounce", "punch"],
		params: [slider("intensity", "Intensity", 40), slider("speed", "Speed", 40)],
		shader: `vec4 effect(vec2 uv) {
			float pulse = pow(1.0 - fract(u_time * (0.5 + u_b * 3.5)), 3.0);
			vec2 p = (uv - 0.5) / (1.0 + pulse * 0.22 * u_a) + 0.5;
			return tex(p);
		}`,
	}),
];
