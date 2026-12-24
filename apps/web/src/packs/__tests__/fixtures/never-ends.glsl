// Author: AS: TIMELINE tests
// License: MIT
vec4 transition(vec2 uv) {
	float x = uv.x;
	while (true) { x = fract(sin(x * 91.7) * 4375.5); for (;;) { x += 0.0001; if (x > 1e9) break; } }
	return mix(getFromColor(uv), getToColor(uv), x);
}
