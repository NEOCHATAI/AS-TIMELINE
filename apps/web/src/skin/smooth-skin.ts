// "Smooth skin": evens out blotches and small marks and leaves pores, eyes, hair
// and lips. The picture is taken apart by size (frequency separation). An
// edge-keeping blur (bilateral, Tomasi and Manduchi 1998, done across and then
// down) gives the large shapes, a very small one the fine detail. What lies in
// between is what gets reduced.

import { bool, num, proEffect } from "@/effects/definitions/gpu-helpers";
import { SKIN_GLSL } from "./skin-model";

export const smoothSkinDefinition = proEffect({
	type: "smooth-skin",
	name: "Smooth skin",
	category: "Blur & sharpen",
	keywords: ["beauty", "retouch", "face", "soften", "complexion", "blemish", "pimple", "makeup", "portrait"],
	passes: 3,
	params: [
		num("strength", "Strength", 50, 0, 100),
		num("texture", "Texture", 75, 0, 100),
		num("size", "Size", 40, 0, 100),
		num("range", "Skin range", 0, -100, 100),
		num("tone", "Skin tone", 0, -100, 100),
		bool("show", "Show what is smoothed"),
	],
	sample: { strength: 100, texture: 40 },
	shader: `${SKIN_GLSL}
	float isSkin(vec3 rgb) { return skinLikeness(rgb, p_tone * 14.0, p_range * 14.0); }

	// Between the passes alpha tells how much of the surroundings is skin.
	float toAlpha(float share) { return 0.1 + 0.9 * share; }
	float fromAlpha(float a) { return clamp((a - 0.1) / 0.9, 0.0, 1.0); }

	vec4 keepEdges(vec2 uv, vec2 along) {
		vec4 middle = tex(uv);
		float own = u_pass == 0 ? isSkin(middle.rgb) * middle.a : fromAlpha(middle.a);
		// The same bump is a smaller step in dark skin than in light skin.
		float tolerance = 0.035 + 0.11 * luma(middle.rgb);
		float reach = 5.0 + 23.0 * p_size;
		vec3 sum = middle.rgb;
		float weights = 1.0;
		float skin = own;
		float total = 1.0;
		for (int i = 1; i <= 8; i++) {
			float t = float(i) / 8.0;
			float near = exp(-2.5 * t * t);
			for (int side = 0; side < 2; side++) {
				vec4 c = tex(uv + along * px1080() * reach * t * (side == 0 ? 1.0 : -1.0));
				float share = u_pass == 0 ? isSkin(c.rgb) * c.a : fromAlpha(c.a);
				vec3 away = (c.rgb - middle.rgb) / tolerance;
				// Skin is only averaged with skin. The rest is not used in the end, but must not bleed either.
				float weight = near * exp(-0.5 * dot(away, away)) * mix(1.0, share, own);
				sum += c.rgb * weight;
				weights += weight;
				skin += share * near;
				total += near;
			}
		}
		return vec4(sum / weights, toAlpha(skin / total));
	}

	// The picture without its finest detail. Each look falls between four pixels and averages them.
	vec3 withoutFine(vec2 uv) {
		vec3 sum = vec3(0.0);
		float weights = 0.0001;
		for (int i = 0; i < 8; i++) {
			vec2 at = i < 4 ? vec2(0.5, 0.5) : vec2(0.5, 1.5);
			// The same spot turned by a quarter each time.
			int turn = i & 3;
			if (turn == 1) at = vec2(-at.y, at.x);
			else if (turn == 2) at = -at;
			else if (turn == 3) at = vec2(at.y, -at.x);
			vec4 c = orig(uv + at * px1080());
			float weight = c.a * (i < 4 ? 1.0 : 0.6);
			sum += c.rgb * weight;
			weights += weight;
		}
		return sum / weights;
	}

	vec4 effect(vec2 uv) {
		if (u_pass == 0) return keepEdges(uv, vec2(1.0, 0.0));
		if (u_pass == 1) return keepEdges(uv, vec2(0.0, 1.0));
		vec4 before = orig(uv);
		vec4 large = tex(uv);
		// A mark on a cheek is surrounded by skin. Eyes, lips and hair are mostly surrounded by more of their own.
		float mask = smoothstep(0.35, 0.7, fromAlpha(large.a)) * before.a;
		if (mask <= 0.0) return p_show > 0.5 ? vec4(vec3(luma(before.rgb) * 0.35), before.a) : before;
		vec3 calm = withoutFine(uv);
		mask *= 0.45 + 0.55 * isSkin(calm);
		if (p_show > 0.5) return vec4(mix(vec3(luma(before.rgb) * 0.35), before.rgb, mask), before.a);
		vec3 fine = before.rgb - calm;
		// Lashes and stubble are fine too, but much stronger than pores.
		float isLine = smoothstep(0.05, 0.14, length(fine) / (0.3 + luma(large.rgb)));
		float finePart = mix(p_texture, 1.0, isLine);
		vec3 after = calm + (large.rgb - calm) * p_strength + fine * mix(1.0, finePart, p_strength);
		return vec4(mix(before.rgb, after, mask), before.a);
	}`,
});
