// Makes the picture that belongs between two filmed frames.
//
// For every small block of the new picture it looks for the movement that lands
// on matching detail in both frames: from a tiny version of the picture up to a
// larger one, refining the match at each size. The new picture is then drawn by
// following that movement half-way, a third of the way, and so on. Where nothing
// matches, or the two frames are different shots, it shows the nearer frame.

import type { SlowMotion } from "@/timeline/types";
import type { GlKit, Surface } from "./gl-kit";

/** Longest side of the picture used for finding movement. */
const SEARCH_SIDE = 640;
/** Pixels between two movement vectors, at every size. */
const CELL = 4;
const SMALLEST_SIDE = 11;

const BRIGHTNESS = `
uniform sampler2D u_before, u_after;
const vec3 LUMA = vec3(0.299, 0.587, 0.114);
void main() {
	colour = vec4(dot(texture(u_before, v_uv).rgb, LUMA), dot(texture(u_after, v_uv).rgb, LUMA), 0.0, 1.0);
}`;

const SEARCH = `
uniform sampler2D u_pair, u_guess;
uniform vec2 u_size, u_grid;
uniform float u_level, u_mix, u_first;

float before(vec2 at) { return textureLod(u_pair, at, u_level).r; }
float after(vec2 at) { return textureLod(u_pair, at, u_level).g; }

float mismatch(vec2 move) {
	float sum = 0.0, squares = 0.0;
	for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
		vec2 at = v_uv + vec2(x, y) / u_size;
		float d = after(at + (1.0 - u_mix) * move) - before(at - u_mix * move);
		sum += d; squares += d * d;
	}
	return squares / 49.0 - 0.7 * sum * sum / 2401.0;
}

vec2 refine(vec2 move) {
	vec2 px = 1.0 / u_size;
	for (int step = 0; step < 5; step++) {
		float a = 0.0, b = 0.0, c = 0.0, r = 0.0;
		vec2 g = vec2(0.0), e = vec2(0.0);
		for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
			vec2 at = v_uv + vec2(x, y) * px;
			vec2 p = at - u_mix * move, q = at + (1.0 - u_mix) * move;
			float d = after(q) - before(p);
			vec2 slope = u_mix * vec2(before(p + vec2(px.x, 0.0)) - before(p - vec2(px.x, 0.0)), before(p + vec2(0.0, px.y)) - before(p - vec2(0.0, px.y)))
				+ (1.0 - u_mix) * vec2(after(q + vec2(px.x, 0.0)) - after(q - vec2(px.x, 0.0)), after(q + vec2(0.0, px.y)) - after(q - vec2(0.0, px.y)));
			slope *= 0.5;
			a += slope.x * slope.x; b += slope.x * slope.y; c += slope.y * slope.y;
			g += slope; e += slope * d; r += d;
		}
		a += 0.004 - g.x * g.x / 49.0; c += 0.004 - g.y * g.y / 49.0; b -= g.x * g.y / 49.0;
		e -= g * r / 49.0;
		vec2 change = -vec2(c * e.x - b * e.y, a * e.y - b * e.x) / (a * c - b * b);
		float far = length(change);
		if (far > 2.0) change *= 2.0 / far;
		move += change * px;
		if (far < 0.02) break;
	}
	return move;
}

void main() {
	vec2 best = u_first > 0.5 ? vec2(0.0) : textureLod(u_guess, v_uv, 0.0).xy;
	float cost = mismatch(best);
	if (u_first < 0.5) {
		for (int i = 0; i < 5; i++) {
			vec2 side = i == 4 ? vec2(0.0) : vec2(i % 2 == 0 ? -1.0 : 1.0, i < 2 ? -1.0 : 1.0);
			vec2 other = i == 4 ? vec2(0.0) : textureLod(u_guess, v_uv + side * 2.0 / u_grid, 0.0).xy;
			float c = mismatch(other);
			if (c < cost * 0.95 - 1e-6) { cost = c; best = other; }
		}
	}
	vec2 finer = refine(best);
	float c = mismatch(finer);
	if (c <= cost) { cost = c; best = finer; }
	colour = vec4(best, sqrt(max(cost, 0.0)), 1.0);
}`;

/** Replaces vectors that disagree with everything around them. */
const SETTLE = `
uniform sampler2D u_moves;
void main() {
	ivec2 last = textureSize(u_moves, 0) - 1, here = ivec2(gl_FragCoord.xy);
	vec3 near[9];
	for (int i = 0; i < 9; i++) near[i] = texelFetch(u_moves, clamp(here + ivec2(i % 3 - 1, i / 3 - 1), ivec2(0), last), 0).xyz;
	float least = 1e9; vec3 best = near[4];
	for (int i = 0; i < 9; i++) {
		float sum = 0.0;
		for (int j = 0; j < 9; j++) sum += length(near[i].xy - near[j].xy) / (near[j].z + 0.01);
		if (i == 4) sum *= 0.9;
		if (sum < least) { least = sum; best = near[i]; }
	}
	colour = vec4(best, 1.0);
}`;

const FOLLOW = `
uniform sampler2D u_before, u_after, u_pair, u_moves;
uniform vec2 u_size, u_grid;
uniform float u_mix;

float inside(vec2 at) { vec2 e = min(at, 1.0 - at) * u_size; return smoothstep(-1.0, 1.0, min(e.x, e.y)); }

void main() {
	vec2 cell = v_uv * u_grid - 0.5, corner = floor(cell);
	vec4 sum = vec4(0.0);
	float total = 0.0, least = 1.0;
	for (int i = 0; i < 5; i++) {
		vec2 at = i == 4 ? v_uv : (corner + vec2(i % 2, i / 2) + 0.5) / u_grid;
		vec2 move = textureLod(u_moves, at, 0.0).xy;
		vec2 p = v_uv - u_mix * move, q = v_uv + (1.0 - u_mix) * move;
		float off = 0.0;
		for (int k = 0; k < 5; k++) {
			vec2 o = (k == 0 ? vec2(0.0) : vec2(k < 3 ? float(k * 2 - 3) : 0.0, k < 3 ? 0.0 : float(k * 2 - 7))) * 1.2 / u_size;
			off += abs(textureLod(u_pair, p + o, 0.0).r - textureLod(u_pair, q + o, 0.0).g);
		}
		off /= 5.0;
		float a = (1.0 - u_mix) * inside(p) + 1e-4, b = u_mix * inside(q) + 1e-4;
		float weight = exp(-off * 60.0) + 1e-6;
		sum += weight * (textureLod(u_before, p, 0.0) * a + textureLod(u_after, q, 0.0) * b) / (a + b);
		total += weight;
		least = min(least, off);
	}
	vec4 nearer = u_mix < 0.5 ? texture(u_before, v_uv) : texture(u_after, v_uv);
	float whole = textureLod(u_moves, vec2(0.5), 20.0).z;
	float lost = max(smoothstep(0.02, 0.035, whole), smoothstep(0.16, 0.34, least));
	colour = mix(sum / total, nearer, lost);
}`;

const BLEND = `
uniform sampler2D u_before, u_after;
uniform float u_mix;
void main() { colour = mix(texture(u_before, v_uv), texture(u_after, v_uv), u_mix); }`;

/** Draws the in-between picture onto `to`. False when only the filmed frames can be shown. */
export function drawInBetween({
	kit,
	before,
	after,
	width,
	height,
	mix,
	mode,
	to,
}: {
	kit: GlKit;
	before: WebGLTexture;
	after: WebGLTexture;
	width: number;
	height: number;
	/** 0 is the first frame, 1 the second. */
	mix: number;
	mode: Exclude<SlowMotion, "off">;
	to: Surface | null;
}): boolean {
	const frames = { u_before: before, u_after: after };
	if (mode === "blend" || !kit.hasFloat) return kit.draw({ shader: BLEND, to, textures: frames, uniforms: { u_mix: mix } });

	const scale = Math.min(1, SEARCH_SIDE / Math.max(width, height));
	const size = { width: Math.max(32, Math.round(width * scale)), height: Math.max(32, Math.round(height * scale)) };
	const pair = kit.surface({ key: "pair", ...size, format: "pair" });
	if (!kit.draw({ shader: BRIGHTNESS, to: pair, textures: frames })) return false;
	kit.shrink(pair);

	let level = 0;
	while (Math.min(size.width, size.height) / 2 ** (level + 1) >= SMALLEST_SIDE) level++;
	let moves: Surface | null = null;
	for (; level >= 0; level--) {
		const at = { width: Math.max(1, size.width >> level), height: Math.max(1, size.height >> level) };
		const grid = { width: Math.ceil(at.width / CELL), height: Math.ceil(at.height / CELL), format: "vectors" as const };
		const found = kit.surface({ key: `found-${level}`, ...grid });
		const settled = kit.surface({ key: `settled-${level}`, ...grid });
		const guess: Surface | null = moves;
		const isDrawn = kit.draw({
			shader: SEARCH,
			to: found,
			textures: { u_pair: pair.texture, u_guess: guess?.texture ?? pair.texture },
			uniforms: {
				u_size: [at.width, at.height],
				u_grid: [guess?.width ?? 1, guess?.height ?? 1],
				u_level: level,
				u_mix: mix,
				u_first: guess ? 0 : 1,
			},
		});
		if (!isDrawn || !kit.draw({ shader: SETTLE, to: settled, textures: { u_moves: found.texture } })) return false;
		moves = settled;
	}
	if (!moves) return false;
	kit.shrink(moves);
	return kit.draw({
		shader: FOLLOW,
		to,
		textures: { ...frames, u_pair: pair.texture, u_moves: moves.texture },
		uniforms: { u_mix: mix, u_size: [size.width, size.height], u_grid: [moves.width, moves.height] },
	});
}
