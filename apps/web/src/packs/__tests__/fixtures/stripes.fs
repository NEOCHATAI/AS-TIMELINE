/*{
	"CREDIT": "by AS: TIMELINE tests",
	"CATEGORIES": ["Pattern"],
	"INPUTS": [
		{ "NAME": "color", "TYPE": "color", "DEFAULT": [1.0, 0.0, 0.0, 1.0] }
	]
}*/
void main() {
	gl_FragColor = isf_FragNormCoord.x < 0.5 ? color : vec4(0.0);
}
