// Colour correction and grading, in the order a colourist works: balance the
// picture, shape the tones, push the colour, apply a look.
//
// Everything here leaves the picture alone until you move a setting, so any of
// them can be added to a clip without changing it.

import { IDENTITY_CURVES_TEXT } from "@/effects/color/curves";
import type { EffectDefinition } from "@/effects/types";
import { bool, choice, color, num, proEffect, widget } from "./gpu-helpers";

const GRADE = "Color grading";

export const LOOKS: Array<[string, string]> = [
	["none", "None"],
	["teal-orange", "Teal & orange"],
	["bleach", "Bleach bypass"],
	["kodak", "Warm film"],
	["fuji", "Cool film"],
	["cross", "Cross process"],
	["noir", "Noir"],
	["day-night", "Day for night"],
	["golden", "Golden hour"],
	["steel", "Cold steel"],
	["matrix", "Green terminal"],
	["matte", "Faded matte"],
	["pop", "Vivid pop"],
];

export const colorEffectDefinitions: EffectDefinition[] = [
	proEffect({
		type: "grade-basic",
		name: "Basic correction",
		category: GRADE,
		keywords: ["exposure", "contrast", "white balance", "temperature", "tint", "highlights", "shadows", "whites", "blacks", "saturation", "vibrance"],
		neutral: true,
		sample: { temperature: 20, exposure: 0.3, contrast: 25, highlights: -30, shadows: 30, saturation: 115 },
		params: [
			num("temperature", "Temperature", 0, -100, 100),
			num("tint", "Tint", 0, -100, 100),
			num("exposure", "Exposure (stops)", 0, -5, 5, { step: 0.05, scale: 1 }),
			num("contrast", "Contrast", 0, -100, 100),
			num("highlights", "Highlights", 0, -100, 100),
			num("shadows", "Shadows", 0, -100, 100),
			num("whites", "Whites", 0, -100, 100),
			num("blacks", "Blacks", 0, -100, 100),
			num("saturation", "Saturation", 100, 0, 200),
			num("vibrance", "Vibrance", 0, -100, 100),
		],
		shader: `
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			vec3 rgb = c.rgb;

			// White balance and exposure are done in linear light, where they behave like a camera.
			if (abs(p_exposure) > 0.0001 || abs(p_temperature) > 0.0001 || abs(p_tint) > 0.0001) {
				vec3 wb = vec3(1.0 + 0.30 * p_temperature + 0.05 * p_tint, 1.0 - 0.25 * p_tint, 1.0 - 0.30 * p_temperature + 0.05 * p_tint);
				wb /= luma(wb);
				rgb = lin2srgb(srgb2lin(rgb) * wb * exp2(p_exposure));
			}

			float l = clamp(luma(rgb), 0.0, 1.0);
			float shadowMask = 1.0 - smoothstep(0.0, 0.55, l);
			float highlightMask = smoothstep(0.45, 1.0, l);
			rgb *= exp2(p_shadows * 0.9 * shadowMask + p_highlights * 0.9 * highlightMask);
			rgb *= exp2(p_whites * 0.5 * smoothstep(0.7, 1.0, l));
			rgb += p_blacks * 0.1 * (1.0 - smoothstep(0.0, 0.25, l));

			vec3 x = clamp(rgb, 0.0, 1.0);
			if (p_contrast > 0.0) rgb += (x * x * (3.0 - 2.0 * x) - x) * p_contrast;
			else rgb += (0.5 + (x - 0.5) * 0.5 - x) * (-p_contrast);

			rgb = mix(vec3(luma(rgb)), rgb, p_saturation);
			float mx = max(rgb.r, max(rgb.g, rgb.b));
			float mn = min(rgb.r, min(rgb.g, rgb.b));
			float sat = (mx - mn) / (mx + 0.0001);
			rgb = mix(vec3(luma(rgb)), rgb, 1.0 + p_vibrance * (1.0 - sat));
			return vec4(rgb, c.a);
		}`,
	}),

	proEffect({
		type: "color-wheels",
		name: "Color wheels",
		category: GRADE,
		keywords: ["lift", "gamma", "gain", "shadows", "midtones", "highlights", "split tone", "grade", "wheels"],
		neutral: true,
		sample: { shHue: 215, shAmt: 40, mdHue: 35, mdAmt: 10, hiHue: 40, hiAmt: 18 },
		params: [
			num("shHue", "Shadows hue", 0, 0, 360, { scale: 360 }),
			num("shAmt", "Shadows colour", 0, 0, 100),
			num("shLvl", "Shadows level", 0, -100, 100),
			num("mdHue", "Midtones hue", 0, 0, 360, { scale: 360 }),
			num("mdAmt", "Midtones colour", 0, 0, 100),
			num("mdLvl", "Midtones level", 0, -100, 100),
			num("hiHue", "Highlights hue", 0, 0, 360, { scale: 360 }),
			num("hiAmt", "Highlights colour", 0, 0, 100),
			num("hiLvl", "Highlights level", 0, -100, 100),
			num("mix", "Mix", 100, 0, 100),
		],
		shader: `
		// A colour that shifts hue without changing brightness.
		vec3 tint(float hue, float amount) {
			vec3 h = hsv2rgb(vec3(hue, 1.0, 1.0));
			return (h - vec3(dot(h, vec3(1.0 / 3.0)))) * amount;
		}
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			vec3 x = c.rgb;
			vec3 lift = tint(p_shHue, p_shAmt) * 0.4 + p_shLvl * 0.25;
			vec3 gamma = tint(p_mdHue, p_mdAmt) * 0.9 + p_mdLvl * 0.6;
			vec3 gain = tint(p_hiHue, p_hiAmt) * 0.8 + p_hiLvl * 0.5;
			vec3 g = x + lift * (1.0 - x);
			g = pow(max(g, 0.0), 1.0 / clamp(1.0 + gamma, 0.2, 5.0));
			g *= 1.0 + gain;
			c.rgb = mix(x, g, p_mix);
			return c;
		}`,
	}),

	proEffect({
		type: "curves",
		name: "Curves",
		category: GRADE,
		keywords: ["rgb curves", "tone curve", "contrast", "s-curve", "levels", "per channel"],
		neutral: true,
		sample: {
			curves: JSON.stringify({
				m: [[0, 0], [0.25, 0.18], [0.75, 0.84], [1, 1]],
				r: [[0, 0], [1, 1]],
				g: [[0, 0], [1, 1]],
				b: [[0, 0.04], [1, 0.94]],
			}),
		},
		curveParam: "curves",
		params: [
			widget("curves", "Curves", IDENTITY_CURVES_TEXT, "curve"),
			num("mix", "Mix", 100, 0, 100),
		],
		shader: `
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			c.rgb = mix(c.rgb, applyCurve(c.rgb), p_mix);
			return c;
		}`,
	}),

	proEffect({
		type: "levels",
		name: "Levels",
		category: GRADE,
		keywords: ["black point", "white point", "gamma", "input", "output", "histogram"],
		neutral: true,
		sample: { inBlack: 8, inWhite: 92, gamma: 120, outBlack: 0, outWhite: 100 },
		params: [
			num("inBlack", "Input black", 0, 0, 100),
			num("inWhite", "Input white", 100, 0, 100),
			num("gamma", "Gamma", 100, 10, 300),
			num("outBlack", "Output black", 0, 0, 100),
			num("outWhite", "Output white", 100, 0, 100),
		],
		shader: `
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			vec3 x = max((c.rgb - p_inBlack) / max(p_inWhite - p_inBlack, 0.001), 0.0);
			x = pow(x, vec3(1.0 / max(p_gamma, 0.05)));
			c.rgb = p_outBlack + x * (p_outWhite - p_outBlack);
			return c;
		}`,
	}),

	proEffect({
		type: "hsl-secondary",
		name: "Color range (HSL)",
		category: GRADE,
		keywords: ["secondary", "isolate", "skin", "sky", "selective color", "hue", "qualifier", "replace color"],
		neutral: true,
		sample: { hue: 20, range: 30, softness: 60, satMin: 8, hueShift: 110, saturation: 30, lightness: 0, showMask: false },
		params: [
			num("hue", "Pick hue", 120, 0, 360, { scale: 360 }),
			num("range", "Range", 30, 1, 180, { scale: 360 }),
			num("softness", "Softness", 50, 0, 100),
			num("satMin", "Ignore dull colours", 15, 0, 100),
			num("hueShift", "Shift hue", 0, -180, 180, { scale: 360 }),
			num("saturation", "Saturation", 0, -100, 100),
			num("lightness", "Lightness", 0, -100, 100),
			bool("showMask", "Show selection", false),
		],
		shader: `
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			vec3 hsv = rgb2hsv(clamp(c.rgb, 0.0, 1.0));
			float d = abs(hsv.x - p_hue);
			d = min(d, 1.0 - d);
			float m = 1.0 - smoothstep(p_range, p_range * (1.0 + p_softness * 2.0) + 0.001, d);
			m *= smoothstep(p_satMin * 0.5, p_satMin + 0.001, hsv.y);
			if (p_showMask > 0.5) return vec4(vec3(m), c.a);
			hsv.x = fract(hsv.x + p_hueShift * m + 1.0);
			hsv.y = clamp(hsv.y * (1.0 + p_saturation * m), 0.0, 1.0);
			vec3 rgb = hsv2rgb(hsv);
			rgb += p_lightness * 0.5 * m;
			return vec4(mix(c.rgb, rgb, m > 0.0 ? 1.0 : 0.0), c.a);
		}`,
	}),

	proEffect({
		type: "look",
		name: "Look (LUT)",
		category: GRADE,
		keywords: ["lut", "cube", "film", "preset", "cinematic", "teal orange", "noir", "bleach bypass", "creative"],
		sample: { look: "teal-orange", intensity: 100 },
		lutParam: "lut",
		params: [
			choice("look", "Built-in look", "teal-orange", LOOKS),
			widget("lut", "Your LUT (.cube)", "", "lut"),
			num("intensity", "Intensity", 100, 0, 100),
		],
		shader: `
		vec3 look(int id, vec3 c) {
			float l = luma(c);
			if (id == 1) { // teal & orange
				c += mix(vec3(0.0, 0.18, 0.26), vec3(0.30, 0.12, -0.10), smoothstep(0.15, 0.85, l)) * 0.55;
				c = (c - 0.5) * 1.1 + 0.5;
				return saturate3(c, 1.12);
			}
			if (id == 2) { // bleach bypass
				vec3 g = vec3(l);
				vec3 bb = mix(2.0 * c * g, 1.0 - 2.0 * (1.0 - c) * (1.0 - g), step(0.5, g));
				return mix(c, bb, 0.65);
			}
			if (id == 3) { // warm film
				c = c * 0.93 + 0.035;
				c *= vec3(1.07, 1.0, 0.88);
				c = mix(c, c * c * (3.0 - 2.0 * c), 0.35);
				return saturate3(c, 0.92);
			}
			if (id == 4) { // cool film
				c = c * 0.94 + 0.03;
				c += mix(vec3(-0.02, 0.04, 0.05), vec3(0.03, 0.0, 0.03), smoothstep(0.2, 0.9, l));
				c = mix(c, c * c * (3.0 - 2.0 * c), 0.3);
				return saturate3(c, 0.95);
			}
			if (id == 5) { // cross process
				c = clamp(c, 0.0, 1.0);
				vec3 x = vec3(smoothstep(0.02, 0.92, c.r), mix(0.04, 0.96, pow(c.g, 0.9)), mix(0.15, 0.8, c.b));
				return saturate3(x, 1.2);
			}
			if (id == 6) { // noir
				float g = smoothstep(0.05, 0.95, l);
				g = g * g * (3.0 - 2.0 * g);
				return vec3(g) * vec3(1.0, 1.0, 1.04);
			}
			if (id == 7) { // day for night
				c = saturate3(c, 0.45) * vec3(0.30, 0.44, 0.75);
				return c + vec3(0.0, 0.012, 0.035);
			}
			if (id == 8) { // golden hour
				c *= vec3(1.14, 1.0, 0.78);
				c += vec3(0.035, 0.012, -0.02);
				return mix(c, c * c * (3.0 - 2.0 * c), 0.25);
			}
			if (id == 9) { // cold steel
				c = saturate3(c, 0.55);
				c = c * vec3(0.92, 1.0, 1.1) + vec3(-0.01, 0.0, 0.025);
				return (c - 0.5) * 1.1 + 0.5;
			}
			if (id == 10) { // green terminal
				return vec3(l * 0.18, l * 1.08, l * 0.3);
			}
			if (id == 11) { // faded matte
				c = c * 0.86 + 0.09;
				return saturate3(c, 0.85);
			}
			if (id == 12) { // vivid pop
				c = saturate3(c, 1.4);
				return mix(c, c * c * (3.0 - 2.0 * c), 0.5);
			}
			return c;
		}
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			vec3 o;
			if (textureSize(u_lut, 0).x > 2) o = applyLut(c.rgb);
			else o = look(int(p_look + 0.5), c.rgb);
			c.rgb = mix(c.rgb, o, p_intensity);
			return c;
		}`,
	}),

	proEffect({
		type: "filmic",
		name: "Filmic tone map",
		category: GRADE,
		keywords: ["aces", "hdr", "highlights", "roll-off", "cinema", "tonemap", "exposure"],
		sample: { amount: 100, exposure: 0.4 },
		params: [
			num("amount", "Amount", 100, 0, 100),
			num("exposure", "Exposure (stops)", 0, -3, 3, { step: 0.05, scale: 1 }),
		],
		shader: `
		vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			// Scaled so that white stays white: the curve only bends what is below it.
			vec3 lin = srgb2lin(c.rgb) * exp2(p_exposure) * 1.35;
			vec3 toned = aces(lin) / aces(vec3(1.35));
			c.rgb = mix(c.rgb, lin2srgb(toned), p_amount);
			return c;
		}`,
	}),

	proEffect({
		type: "channel-mixer",
		name: "Channel mixer",
		category: GRADE,
		keywords: ["rgb", "black and white mix", "monochrome", "swap channels", "cross"],
		neutral: true,
		sample: { rr: 100, rg: 40, rb: -40, gr: 0, gg: 100, gb: 0, br: -30, bg: 40, bb: 100, mono: false },
		params: [
			num("rr", "Red from red", 100, -200, 200),
			num("rg", "Red from green", 0, -200, 200),
			num("rb", "Red from blue", 0, -200, 200),
			num("gr", "Green from red", 0, -200, 200),
			num("gg", "Green from green", 100, -200, 200),
			num("gb", "Green from blue", 0, -200, 200),
			num("br", "Blue from red", 0, -200, 200),
			num("bg", "Blue from green", 0, -200, 200),
			num("bb", "Blue from blue", 100, -200, 200),
			bool("mono", "Black & white (use the red row)", false),
		],
		shader: `
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			vec3 o = vec3(dot(c.rgb, vec3(p_rr, p_rg, p_rb)), dot(c.rgb, vec3(p_gr, p_gg, p_gb)), dot(c.rgb, vec3(p_br, p_bg, p_bb)));
			if (p_mono > 0.5) o = vec3(o.r);
			c.rgb = o;
			return c;
		}`,
	}),

	proEffect({
		type: "tint-map",
		name: "Tint (map black & white)",
		category: GRADE,
		keywords: ["duotone", "gradient map", "colorize", "monochrome", "sepia", "two colour"],
		sample: { shadows: "#1b2a49", highlights: "#ffd9a0", amount: 100 },
		params: [
			color("shadows", "Map black to", "#000000"),
			color("highlights", "Map white to", "#ffffff"),
			num("amount", "Amount", 100, 0, 100),
		],
		shader: `
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			vec3 mapped = mix(p_shadows, p_highlights, clamp(luma(c.rgb), 0.0, 1.0));
			c.rgb = mix(c.rgb, mapped, p_amount);
			return c;
		}`,
	}),

	proEffect({
		type: "vignette-pro",
		name: "Vignette (pro)",
		category: GRADE,
		keywords: ["darken edges", "spotlight", "focus", "feather", "roundness"],
		neutral: true,
		sample: { amount: 60, midpoint: 45, roundness: 30, feather: 55 },
		params: [
			num("amount", "Amount", 0, -100, 100),
			num("midpoint", "Midpoint", 50, 0, 100),
			num("roundness", "Roundness", 0, 0, 100),
			num("feather", "Feather", 50, 1, 100),
		],
		shader: `
		vec4 effect(vec2 uv) {
			vec4 c = tex(uv);
			float aspect = u_resolution.x / u_resolution.y;
			vec2 p = (uv - 0.5) * 2.0;
			p.x *= mix(1.0, aspect, p_roundness);
			float corner = mix(1.4142, length(vec2(aspect, 1.0)), p_roundness);
			float d = length(p) / corner;
			float m = smoothstep(p_midpoint * 0.9, p_midpoint * 0.9 + p_feather * 0.9 + 0.01, d);
			if (p_amount >= 0.0) c.rgb *= 1.0 - m * p_amount;
			else c.rgb = mix(c.rgb, vec3(1.0), m * -p_amount);
			return c;
		}`,
	}),
];
