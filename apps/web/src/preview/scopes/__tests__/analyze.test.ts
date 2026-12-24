import { describe, expect, test } from "bun:test";
import { analyzeFrame, chroma, VECTOR_SIZE, vectorTargets, WAVE_ROWS } from "../analyze";

const solid = (w: number, h: number, [r, g, b]: [number, number, number]) => {
	const data = new Uint8ClampedArray(w * h * 4);
	for (let i = 0; i < w * h; i++) data.set([r, g, b, 255], i * 4);
	return data;
};

describe("scopes", () => {
	test("a grey picture is one line on the waveform and one dot at the centre of the vectorscope", () => {
		const data = analyzeFrame(solid(8, 4, [128, 128, 128]), 8, 4);
		const row = WAVE_ROWS - 1 - Math.floor((128 / 256) * WAVE_ROWS);
		for (let x = 0; x < 8; x++) expect(data.waveLuma[row * 8 + x]).toBe(4);
		const centre = Math.round(0.5 * (VECTOR_SIZE - 1));
		expect(data.vector[centre * VECTOR_SIZE + centre]).toBe(32);
		expect(data.histLuma[128]).toBe(32);
	});

	test("red lands upper left on the vectorscope, blue to the right", () => {
		const [cbRed, crRed] = chroma(1, 0, 0);
		expect(cbRed).toBeLessThan(0.5);
		expect(crRed).toBeGreaterThan(0.99);
		const [cbBlue, crBlue] = chroma(0, 0, 1);
		expect(cbBlue).toBeGreaterThan(0.99);
		expect(crBlue).toBeLessThan(0.5);
		const targets = Object.fromEntries(vectorTargets().map((t) => [t.name, t]));
		expect(targets.R.y).toBeLessThan(0.5);
		expect(targets.B.x).toBeGreaterThan(0.5);
		expect(targets.G.y).toBeGreaterThan(0.5);
	});

	test("channels are counted separately in the histogram and parade", () => {
		const data = analyzeFrame(solid(4, 4, [255, 0, 100]), 4, 4);
		expect(data.histR[255]).toBe(16);
		expect(data.histG[0]).toBe(16);
		expect(data.histB[100]).toBe(16);
		// Red is at the very top of the parade, green at the very bottom.
		expect(data.waveR[0 * 4 + 1]).toBe(4);
		expect(data.waveG[(WAVE_ROWS - 1) * 4 + 1]).toBe(4);
	});

	test("clipping is measured", () => {
		const half = new Uint8ClampedArray(4 * 4 * 4);
		for (let i = 0; i < 16; i++) half.set(i < 4 ? [255, 255, 255, 255] : [100, 100, 100, 255], i * 4);
		const data = analyzeFrame(half, 4, 4);
		expect(data.clippedHigh).toBeCloseTo(0.25, 5);
		expect(data.clippedLow).toBe(0);
	});
});
