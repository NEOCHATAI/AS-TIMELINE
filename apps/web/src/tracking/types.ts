// Shapes shared by the tracking code. Pixel positions count from the centre of the top-left pixel.

/** One decoded picture in grey, 0 (black) to 255 (white). `time` is seconds of source time. */
export interface GrayFrame {
	time: number;
	duration: number;
	gray: Float32Array;
	width: number;
	height: number;
}

/** A single-channel picture. */
export interface GrayImage {
	data: Float32Array;
	width: number;
	height: number;
}

/** A rectangle in 0..1 fractions of the picture; x and y are its top-left corner. */
export interface FractionBox {
	x: number;
	y: number;
	width: number;
	height: number;
}
