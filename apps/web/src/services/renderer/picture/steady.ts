// Draws a frame turned, scaled and shifted, for steadying a shaky shot. The
// corrections are small, so the picture is read with a sharpening filter
// (Catmull-Rom): plain reading would soften every frame a little differently.

import type { Correction } from "@/tracking/stabilization-data";
import type { GlKit, Surface } from "./gl-kit";

const STEADY = `
uniform sampler2D u_picture;
uniform vec2 u_size;
uniform vec2 u_shift;
uniform vec2 u_turn; // cosine and sine
uniform float u_scale;

vec4 sharp(vec2 at) {
	vec2 middle = floor(at - 0.5) + 0.5;
	vec2 f = at - middle;
	vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
	vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
	vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
	vec2 w3 = f * f * (-0.5 + 0.5 * f);
	vec2 w12 = w1 + w2;
	vec2 p0 = (middle - 1.0) / u_size;
	vec2 p12 = (middle + w2 / w12) / u_size;
	vec2 p3 = (middle + 2.0) / u_size;
	vec4 sum = texture(u_picture, vec2(p12.x, p0.y)) * w12.x * w0.y
		+ texture(u_picture, vec2(p0.x, p12.y)) * w0.x * w12.y
		+ texture(u_picture, p12) * w12.x * w12.y
		+ texture(u_picture, vec2(p3.x, p12.y)) * w3.x * w12.y
		+ texture(u_picture, vec2(p12.x, p3.y)) * w12.x * w3.y;
	return sum / (w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y);
}

void main() {
	vec2 p = (v_uv - 0.5) * u_size - u_shift;
	p = vec2(u_turn.x * p.x + u_turn.y * p.y, u_turn.x * p.y - u_turn.y * p.x) / u_scale;
	vec4 c = clamp(sharp(p + u_size * 0.5), 0.0, 1.0);
	colour = vec4(min(c.rgb, c.a), c.a);
}`;

export function drawSteady({
	kit,
	picture,
	width,
	height,
	correction: { dx, dy, rotation, scale },
	to,
}: {
	kit: GlKit;
	picture: WebGLTexture;
	width: number;
	height: number;
	correction: Correction;
	to: Surface | null;
}): boolean {
	const angle = (rotation * Math.PI) / 180;
	return kit.draw({
		shader: STEADY,
		to,
		textures: { u_picture: picture },
		uniforms: {
			u_size: [width, height],
			u_shift: [dx * width, dy * height],
			u_turn: [Math.cos(angle), Math.sin(angle)],
			u_scale: scale,
		},
	});
}
