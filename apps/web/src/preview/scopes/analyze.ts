// The numbers behind the scopes: waveform, RGB parade, vectorscope, histogram.
// Pure functions over a small copy of the picture, so they are easy to test.

export const WAVE_ROWS = 128;
export const VECTOR_SIZE = 160;

export interface ScopeData {
	width: number;
	height: number;
	/** Per column, how many pixels fall at each of WAVE_ROWS levels (bottom row = black). */
	waveLuma: Float32Array;
	waveR: Float32Array;
	waveG: Float32Array;
	waveB: Float32Array;
	/** VECTOR_SIZE x VECTOR_SIZE, Cb across and Cr up. */
	vector: Float32Array;
	histR: Uint32Array;
	histG: Uint32Array;
	histB: Uint32Array;
	histLuma: Uint32Array;
	/** Share of pixels at 0 or at 255 in any channel (clipping). */
	clippedLow: number;
	clippedHigh: number;
}

/** Rec. 709 chroma, each 0..1 with 0.5 as neutral. */
export function chroma(r: number, g: number, b: number): [number, number] {
	const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
	return [(b - y) / 1.8556 + 0.5, (r - y) / 1.5748 + 0.5];
}

export function lumaOf(r: number, g: number, b: number): number {
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** `data` is RGBA, 0..255. */
export function analyzeFrame(data: ArrayLike<number>, width: number, height: number): ScopeData {
	const waveLuma = new Float32Array(width * WAVE_ROWS);
	const waveR = new Float32Array(width * WAVE_ROWS);
	const waveG = new Float32Array(width * WAVE_ROWS);
	const waveB = new Float32Array(width * WAVE_ROWS);
	const vector = new Float32Array(VECTOR_SIZE * VECTOR_SIZE);
	const histR = new Uint32Array(256);
	const histG = new Uint32Array(256);
	const histB = new Uint32Array(256);
	const histLuma = new Uint32Array(256);
	let low = 0;
	let high = 0;
	const rowOf = (value: number) => WAVE_ROWS - 1 - Math.min(WAVE_ROWS - 1, Math.floor((value / 256) * WAVE_ROWS));

	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const i = (y * width + x) * 4;
			const r = data[i];
			const g = data[i + 1];
			const b = data[i + 2];
			const luma = lumaOf(r, g, b);
			const column = x;
			waveLuma[rowOf(luma) * width + column]++;
			waveR[rowOf(r) * width + column]++;
			waveG[rowOf(g) * width + column]++;
			waveB[rowOf(b) * width + column]++;
			histR[r]++;
			histG[g]++;
			histB[b]++;
			histLuma[Math.min(255, Math.round(luma))]++;
			if (r === 0 || g === 0 || b === 0) low++;
			if (r === 255 || g === 255 || b === 255) high++;

			const [cb, cr] = chroma(r / 255, g / 255, b / 255);
			const vx = Math.min(VECTOR_SIZE - 1, Math.max(0, Math.round(cb * (VECTOR_SIZE - 1))));
			const vy = Math.min(VECTOR_SIZE - 1, Math.max(0, Math.round((1 - cr) * (VECTOR_SIZE - 1))));
			vector[vy * VECTOR_SIZE + vx]++;
		}
	}
	const total = Math.max(1, width * height);
	return {
		width,
		height,
		waveLuma,
		waveR,
		waveG,
		waveB,
		vector,
		histR,
		histG,
		histB,
		histLuma,
		clippedLow: low / total,
		clippedHigh: high / total,
	};
}

/** Where the six colour targets and the skin-tone line sit on the vectorscope, 0..1 across and 0..1 down. */
export function vectorTargets(): Array<{ name: string; color: string; x: number; y: number }> {
	const colors: Array<[string, string, [number, number, number]]> = [
		["R", "#ff4d4d", [1, 0, 0]],
		["Y", "#ffe14d", [1, 1, 0]],
		["G", "#4dff7a", [0, 1, 0]],
		["C", "#4dffff", [0, 1, 1]],
		["B", "#4d6bff", [0, 0, 1]],
		["M", "#ff4dff", [1, 0, 1]],
	];
	return colors.map(([name, color, [r, g, b]]) => {
		// The graticule boxes sit at 75% saturation, as on a hardware scope.
		const [cb, cr] = chroma(r * 0.75, g * 0.75, b * 0.75);
		return { name, color, x: cb, y: 1 - cr };
	});
}

/** The skin-tone line points this way from the centre, in degrees counter-clockwise from "right". */
export const SKIN_LINE_DEGREES = 123;
