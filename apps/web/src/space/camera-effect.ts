// The camera's settings, and its place among the effects.

import type { EffectDefinition } from "@/effects/types";
import type { ParamDefinition } from "@/params";
import { STANDARD_LENS, type CameraSettings } from "./camera";

export const CAMERA_TYPE = "camera-3d";

const amount = ({ key, label, min, max, step = 1, value = 0 }: { key: keyof CameraSettings; label: string; min: number; max: number; step?: number; value?: number }): ParamDefinition => ({
	key,
	label,
	type: "number",
	default: value,
	min,
	max,
	step,
});

export const cameraParams: ParamDefinition[] = [
	amount({ key: "x", label: "Move right", min: -20_000, max: 20_000, step: 10 }),
	amount({ key: "y", label: "Move down", min: -20_000, max: 20_000, step: 10 }),
	amount({ key: "forward", label: "Move in", min: -50_000, max: 50_000, step: 10 }),
	amount({ key: "orbit", label: "Orbit", min: -3600, max: 3600 }),
	amount({ key: "rise", label: "Orbit up", min: -89, max: 89 }),
	amount({ key: "pan", label: "Look right", min: -360, max: 360, step: 0.5 }),
	amount({ key: "tilt", label: "Look up", min: -89, max: 89, step: 0.5 }),
	amount({ key: "roll", label: "Roll", min: -3600, max: 3600, step: 0.5 }),
	amount({ key: "lens", label: "Lens (mm)", min: 8, max: 400, value: STANDARD_LENS }),
	amount({ key: "blur", label: "Background blur", min: 0, max: 200 }),
	amount({ key: "focus", label: "Focus depth", min: -20_000, max: 50_000, step: 10 }),
];

/** The gallery's picture of it: two cards standing in space. The renderer never runs this. */
const PICTURE = `
vec4 card(vec2 uv, vec2 middle, float turn, float size) {
	float k = tan(turn);
	vec2 p = uv - middle;
	float depth = 1.0 + p.x * k;
	vec2 at = vec2(p.x / (cos(turn) * depth), p.y / depth) / size + 0.5;
	vec2 inside = step(vec2(0.0), at) * step(at, vec2(1.0));
	return vec4(tex(clamp(at, 0.0, 1.0)).rgb * (0.75 + 0.35 * depth * 0.6), inside.x * inside.y);
}
vec4 effect(vec2 uv) {
	float sway = sin(u_time * 1.3) * 0.18;
	vec3 colour = mix(vec3(0.05, 0.07, 0.12), vec3(0.13, 0.19, 0.3), uv.y);
	vec4 back = card(uv, vec2(0.68 - sway * 0.3, 0.6), -0.75 + sway, 0.46);
	vec4 front = card(uv, vec2(0.38 + sway * 0.3, 0.46), 0.6 + sway, 0.66);
	colour = mix(colour, back.rgb * 0.7, back.a);
	colour = mix(colour, front.rgb, front.a);
	return vec4(colour, 1.0);
}`;

export const cameraDefinition: EffectDefinition = {
	type: CAMERA_TYPE,
	name: "3D camera",
	keywords: ["camera", "3d", "orbit", "dolly", "fly", "parallax", "depth of field", "perspective", "lens"],
	category: "3D",
	layerOnly: true,
	params: cameraParams,
	renderer: { passes: [], gpu: { shader: PICTURE, uniforms: () => [] } },
};
