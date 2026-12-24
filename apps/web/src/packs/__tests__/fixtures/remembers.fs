/*{
	"INPUTS": [{ "NAME": "inputImage", "TYPE": "image" }],
	"PASSES": [{ "TARGET": "last", "PERSISTENT": true }, {}]
}*/
void main() { gl_FragColor = mix(IMG_THIS_PIXEL(inputImage), IMG_THIS_PIXEL(last), 0.9); }
