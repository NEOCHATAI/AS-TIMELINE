// Takes the background out of a picture with a small black and white one that
// says what to keep. The small one is fitted to the edges of the large one: the
// colours on both sides of an edge are known from around it, and where a pixel's
// colour lies between them says how much of it is subject. Where the two sides
// look alike, the small picture's values on pixels of the same colour count
// ("joint bilateral upsampling", Kopf et al. 2007).

import type { ClipCutout } from "@/cutout/types";
import type { GlKit, Surface } from "./gl-kit";

const CUT = `
uniform sampler2D u_picture;
uniform sampler2D u_matte;
uniform sampler2D u_next;
uniform float u_mix;
uniform vec2 u_cells;
uniform float u_grow;   // cells
uniform float u_soften; // cells
uniform float u_invert;

float kept(vec2 at) {
	return mix(texture(u_matte, at).r, texture(u_next, at).r, u_mix);
}

/** Around a point, the most (or least) that is kept. */
float grown(vec2 at) {
	float a = kept(at);
	if (abs(u_grow) < 0.05) return a;
	for (int i = 0; i < 12; i++) {
		float angle = float(i) * 0.5235988;
		float near = kept(at + vec2(cos(angle), sin(angle)) * abs(u_grow) / u_cells);
		a = u_grow > 0.0 ? max(a, near) : min(a, near);
	}
	return a;
}

float softened(vec2 at) {
	if (u_soften < 0.05) return grown(at);
	float sum = grown(at);
	float weight = 1.0;
	for (int i = 0; i < 12; i++) {
		float angle = float(i) * 0.5235988 + 0.26;
		vec2 way = vec2(cos(angle), sin(angle)) * u_soften / u_cells;
		sum += grown(at + way * 0.5) * 0.8 + grown(at + way) * 0.45;
		weight += 1.25;
	}
	return sum / weight;
}

void main() {
	vec4 here = texture(u_picture, v_uv);
	vec2 reach = 3.0 / u_cells;
	vec4 around = vec4(kept(v_uv + reach), kept(v_uv - reach), kept(v_uv + vec2(reach.x, -reach.y)), kept(v_uv + vec2(-reach.x, reach.y)));
	float middle = kept(v_uv);
	float least = min(min(min(around.x, around.y), min(around.z, around.w)), middle);
	float most = max(max(max(around.x, around.y), max(around.z, around.w)), middle);
	// Most of a picture is nowhere near an edge.
	if (most < 0.04 || least > 0.96) {
		float a = abs((u_soften + abs(u_grow) < 0.05 ? step(0.5, middle) : softened(v_uv)) - u_invert);
		colour = vec4(here.rgb * a, here.a * a);
		return;
	}

	vec2 at = v_uv * u_cells;
	vec2 base = floor(at) + 0.5;
	vec4 subject = vec4(0.0); // sum of colours, and of weights
	vec4 behind = vec4(0.0);
	float subjectSquares = 0.0;
	float behindSquares = 0.0;
	float alike = 0.0;
	float alikeWeight = 0.0;
	for (int y = -3; y <= 3; y++) {
		for (int x = -3; x <= 3; x++) {
			vec2 cell = base + vec2(x, y);
			vec2 apart = at - cell;
			vec3 c = texture(u_picture, cell / u_cells).rgb;
			float k = kept(cell / u_cells);
			float near = exp(-dot(apart, apart) / 5.0);
			float s = near * smoothstep(0.75, 1.0, k);
			float b = near * smoothstep(0.25, 0.0, k);
			subject += vec4(c, 1.0) * s;
			behind += vec4(c, 1.0) * b;
			subjectSquares += dot(c, c) * s;
			behindSquares += dot(c, c) * b;
			vec3 other = c - here.rgb;
			float w = exp(-dot(apart, apart) / 1.4) * (0.03 + exp(-dot(other, other) * 70.0));
			alike += k * w;
			alikeWeight += w;
		}
	}
	// Between strands of hair neither side is that near, so look further out for the one that is missing.
	float isNearSubject = smoothstep(0.02, 0.2, subject.a);
	float needsSubject = 1.0 - smoothstep(0.1, 0.6, subject.a);
	float needsBehind = 1.0 - smoothstep(0.1, 0.6, behind.a);
	if (needsSubject + needsBehind > 0.0) {
		for (int ring = 0; ring < 6; ring++) {
			float far = 5.0 * pow(1.7, float(ring));
			for (int i = 0; i < 10; i++) {
				float angle = float(i) * 0.6283185 + float(ring) * 0.4;
				vec2 spot = v_uv + vec2(cos(angle), sin(angle)) * far / u_cells;
				vec3 c = texture(u_picture, spot).rgb;
				float k = kept(spot);
				float s = needsSubject * smoothstep(0.8, 1.0, k) * 2.0 / far;
				float b = needsBehind * smoothstep(0.12, 0.0, k) * 2.0 / far;
				subject += vec4(c, 1.0) * s;
				behind += vec4(c, 1.0) * b;
				subjectSquares += dot(c, c) * s;
				behindSquares += dot(c, c) * b;
			}
		}
	}
	float a = alike / alikeWeight;
	vec3 inner = here.rgb;
	vec3 outer = here.rgb;
	float knowsSubject = smoothstep(0.02, 0.2, subject.a);
	float knowsBoth = 0.0;
	if (subject.a > 0.001) inner = subject.rgb / subject.a;
	if (subject.a > 0.001 && behind.a > 0.001) {
		// This pixel is a mix of the two sides. How much of each is where its colour lies between theirs.
		outer = behind.rgb / behind.a;
		vec3 way = inner - outer;
		float apart = dot(way, way);
		float spread = max(0.0, subjectSquares / subject.a - dot(inner, inner)) + max(0.0, behindSquares / behind.a - dot(outer, outer));
		float mixed = clamp(dot(here.rgb - outer, way) / max(apart, 1e-5), 0.0, 1.0);
		knowsBoth = smoothstep(1.0, 5.0, apart / (spread + 0.0015)) * knowsSubject * smoothstep(0.02, 0.2, behind.a);
		a = mix(a, mixed, knowsBoth);
	}
	// Where the edge is moved or softened on purpose, following the picture's own would undo it.
	float byHand = clamp((abs(u_grow) + u_soften) * 0.7, 0.0, 1.0);
	if (byHand > 0.0) a = mix(a, softened(v_uv), byHand);
	// Saving the small picture leaves a little noise in what is all kept or all gone.
	a = clamp((a - 0.04) / 0.92, 0.0, 1.0);

	// Pixels at the edge are partly background. Where its colour is known it is taken out of the
	// mix, which leaves the subject's own; where hardly any subject is left, that would be noise.
	vec3 own = clamp((here.rgb - outer * (1.0 - a)) / max(a, 0.05), 0.0, 1.0);
	vec3 guess = mix(here.rgb, inner, (1.0 - smoothstep(0.4, 1.0, a)) * isNearSubject);
	vec3 rgb = mix(guess, mix(inner, own, smoothstep(0.2, 0.7, a)), knowsBoth);
	rgb = mix(rgb, here.rgb, u_invert);
	a = mix(a, 1.0 - a, u_invert);
	colour = vec4(rgb * a, a * here.a);
}`;

/** Cells of the small picture. */
const MOST_GROWTH = 5;
const MOST_SOFTNESS = 6;

export function drawCut({
	kit,
	picture,
	matte,
	next,
	mix,
	cells,
	look: { grow, soften, isInverted },
	to,
}: {
	kit: GlKit;
	picture: WebGLTexture;
	matte: WebGLTexture;
	/** The matte's following picture, for in-between moments. */
	next: WebGLTexture | null;
	mix: number;
	cells: { width: number; height: number };
	look: Pick<ClipCutout, "grow" | "soften" | "isInverted">;
	to: Surface | null;
}): boolean {
	return kit.draw({
		shader: CUT,
		to,
		textures: { u_picture: picture, u_matte: matte, u_next: next ?? matte },
		uniforms: {
			u_mix: next ? mix : 0,
			u_cells: [cells.width, cells.height],
			u_grow: (grow / 100) * MOST_GROWTH,
			u_soften: (soften / 100) * MOST_SOFTNESS,
			u_invert: isInverted ? 1 : 0,
		},
	});
}
