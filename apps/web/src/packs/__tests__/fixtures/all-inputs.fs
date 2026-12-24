/*{
	"DESCRIPTION": "Test effect with every kind of input",
	"CREDIT": "by AS: TIMELINE tests",
	"CATEGORIES": ["Test", "Color"],
	"INPUTS": [
		{ "NAME": "inputImage", "TYPE": "image" },
		{ "NAME": "amount", "LABEL": "Amount", "TYPE": "float", "MIN": 0.0, "MAX": 2.0, "DEFAULT": 1.0 },
		{ "NAME": "invert", "TYPE": "bool", "DEFAULT": false },
		{ "NAME": "mode", "TYPE": "long", "VALUES": [0, 1, 5], "LABELS": ["Plain", "Left half", "Clock"], "DEFAULT": 0 },
		{ "NAME": "tint", "TYPE": "color", "DEFAULT": [1.0, 1.0, 1.0, 1.0] },
		{ "NAME": "shift", "TYPE": "point2D", "DEFAULT": [0.0, 0.0], "MIN": [-1.0, -1.0], "MAX": [1.0, 1.0] },
	]
}*/

float brighten(float x) { return x * amount; }

void main() {
	vec2 sample = isf_FragNormCoord + shift;
	vec4 texture = IMG_NORM_PIXEL(inputImage, sample);
	if (mode == 1 && gl_FragCoord.x > RENDERSIZE.x * 0.5) texture = IMG_THIS_PIXEL(inputImage);
	else texture.rgb = vec3(brighten(texture.r), brighten(texture.g), brighten(texture.b));
	if (mode == 5) texture.rgb = vec3(fract(TIME), float(FRAMEINDEX % 30) / 30.0, TIMEDELTA * 15.0);
	if (invert) texture.rgb = 1.0 - texture.rgb;
	gl_FragColor = texture * tint;
}
