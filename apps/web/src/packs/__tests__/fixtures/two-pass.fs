/*{
	"CREDIT": "AS: TIMELINE tests",
	"CATEGORIES": ["Blur"],
	"INPUTS": [
		{ "NAME": "inputImage", "TYPE": "image" },
		{ "NAME": "divide", "TYPE": "float", "MIN": 1, "MAX": 64, "DEFAULT": 32 }
	],
	"PASSES": [
		{ "TARGET": "small", "WIDTH": "max(1.0, floor($WIDTH / $divide))", "HEIGHT": "floor($HEIGHT/$divide)", "FLOAT": true },
		{ }
	]
}*/
void main() {
	if (PASSINDEX == 0) gl_FragColor = IMG_THIS_PIXEL(inputImage) * 4.0;
	else gl_FragColor = vec4((IMG_NORM_PIXEL(small, isf_FragNormCoord) / 4.0).rgb, 1.0);
}
