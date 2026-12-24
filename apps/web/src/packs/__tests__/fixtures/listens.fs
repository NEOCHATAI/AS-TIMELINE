/*{ "INPUTS": [{ "NAME": "inputImage", "TYPE": "image" }, { "NAME": "fft", "TYPE": "audioFFT" }] }*/
void main() { gl_FragColor = IMG_NORM_PIXEL(fft, isf_FragNormCoord); }
