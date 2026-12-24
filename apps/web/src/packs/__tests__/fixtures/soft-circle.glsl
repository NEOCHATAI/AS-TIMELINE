// Author: AS: TIMELINE tests
// License: MIT
// Description: A circle opens on the next picture.
// Tags: circle, iris
uniform float softness; // = 0.2
uniform vec2 center; // = vec2(0.5, 0.5)
uniform vec3 ringColor; // = vec3(1.0, 0.5, 0.0)
uniform bool ring; // = false

vec4 transition (vec2 uv) {
	float d = distance(uv, center) * 1.5;
	float edge = progress * (1.1 + softness * 2.0) - softness;
	float m = 1.0 - smoothstep(edge - softness, edge + softness, d);
	m = progress <= 0.0 ? 0.0 : progress >= 1.0 ? 1.0 : m;
	vec4 color = mix(getFromColor(uv), getToColor(uv), m);
	if (ring && m > 0.4 && m < 0.6) color.rgb = ringColor;
	return color;
}
