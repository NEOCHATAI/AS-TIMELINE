import { forEachSpectrum } from "./spectrum";
import { signalSeconds, toMono, type AudioSignal } from "./types";
import { buildWaveform } from "./waveform";

const LOWEST_HZ = 40;
const FLOOR_DB = -96;
const CEILING_DB = -12;

export interface SpectrogramData {
	width: number;
	height: number;
	/** 0 to 255 per pixel, top row first. */
	levels: Uint8ClampedArray;
	lowestHz: number;
	highestHz: number;
}

/** Row of a frequency, 0 at the top. Octaves are evenly spaced, as we hear them. */
export function frequencyToRow({
	frequency,
	height,
	lowestHz,
	highestHz,
}: {
	frequency: number;
	height: number;
	lowestHz: number;
	highestHz: number;
}): number {
	const share = Math.log(frequency / lowestHz) / Math.log(highestHz / lowestHz);
	return (1 - share) * (height - 1);
}

export function computeSpectrogram({
	signal,
	width,
	height,
}: {
	signal: AudioSignal;
	width: number;
	height: number;
}): SpectrogramData {
	const { sampleRate } = signal;
	const samples = toMono(signal);
	const highestHz = Math.min(20_000, sampleRate / 2);
	const size = 2 ** Math.round(Math.log2(sampleRate * 0.0427));
	const binHz = sampleRate / size;
	const hop = Math.max(1, Math.floor(samples.length / width));
	const levels = new Uint8ClampedArray(width * height);
	const rows = Array.from({ length: height }, (_, row) => {
		const share = (half: number) =>
			LOWEST_HZ * (highestHz / LOWEST_HZ) ** (1 - (row + half) / (height - 1));
		return { from: share(0.5) / binHz, to: share(-0.5) / binHz };
	});
	forEachSpectrum({
		samples,
		size,
		hop,
		visit: (magnitudes, column) => {
			if (column >= width) return;
			rows.forEach(({ from, to }, row) => {
				// Low rows fall between bins, high rows cover several.
				const middle = (from + to) / 2;
				const below = Math.floor(middle);
				let level =
					(magnitudes[below] ?? 0) * (1 - middle + below) + (magnitudes[below + 1] ?? 0) * (middle - below);
				for (let bin = Math.ceil(from); bin <= to && bin < magnitudes.length; bin++) {
					level = Math.max(level, magnitudes[bin]);
				}
				const db = 20 * Math.log10(level + 1e-9);
				levels[row * width + column] = ((db - FLOOR_DB) / (CEILING_DB - FLOOR_DB)) * 255;
			});
		},
	});
	return { width, height, levels, lowestHz: LOWEST_HZ, highestHz };
}

/** Black through violet and orange to pale yellow, evenly getting lighter. */
const COLOR_STOPS: Array<[number, number, number]> = [
	[0, 0, 4],
	[40, 11, 84],
	[101, 21, 110],
	[159, 42, 99],
	[212, 72, 66],
	[245, 125, 21],
	[250, 193, 39],
	[252, 255, 164],
];

function levelColor(level: number): [number, number, number] {
	const at = (level / 255) * (COLOR_STOPS.length - 1);
	const index = Math.min(COLOR_STOPS.length - 2, Math.floor(at));
	const share = at - index;
	const channel = (c: 0 | 1 | 2) =>
		COLOR_STOPS[index][c] + (COLOR_STOPS[index + 1][c] - COLOR_STOPS[index][c]) * share;
	return [channel(0), channel(1), channel(2)];
}

/** A round step that gives about `count` labels over `span` seconds. */
export function labelStep(span: number, count: number): number {
	const steps = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];
	return steps.find((step) => span / step <= count) ?? steps[steps.length - 1];
}

export function formatClock(seconds: number, step = 1): string {
	const minutes = Math.floor(seconds / 60);
	const rest = seconds - minutes * 60;
	const digits = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
	return `${minutes}:${rest.toFixed(digits).padStart(digits ? 3 + digits : 2, "0")}`;
}

const MARGIN = { left: 46, right: 10, top: 8, bottom: 22 };
const WAVE_HEIGHT = 56;
const GAP = 6;
const FREQUENCY_LABELS = [50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000];

/**
 * Draws waveform and spectrogram under one time axis. Needs an OffscreenCanvas,
 * so it works in a worker as well as on the page.
 */
export function drawSpectrogram({
	signal,
	offset = 0,
	width = 1200,
	height = 520,
}: {
	signal: AudioSignal;
	/** Timeline second of the first sample, for the labels. */
	offset?: number;
	width?: number;
	height?: number;
}): ImageData {
	const canvas = new OffscreenCanvas(width, height);
	const context = canvas.getContext("2d");
	if (!context) throw new Error("No 2D canvas");
	const plotWidth = width - MARGIN.left - MARGIN.right;
	const plotTop = MARGIN.top + WAVE_HEIGHT + GAP;
	const plotHeight = height - plotTop - MARGIN.bottom;
	const duration = signalSeconds(signal);

	context.fillStyle = "#0b0b10";
	context.fillRect(0, 0, width, height);

	const waveform = buildWaveform({ signal, points: plotWidth });
	const middle = MARGIN.top + WAVE_HEIGHT / 2;
	const bar = plotWidth / waveform.max.length;
	for (let point = 0; point < waveform.max.length; point++) {
		const x = MARGIN.left + point * bar;
		const top = middle - Math.min(1, waveform.max[point]) * (WAVE_HEIGHT / 2);
		const bottom = middle - Math.max(-1, waveform.min[point]) * (WAVE_HEIGHT / 2);
		context.fillStyle = "#5f7fb8";
		context.fillRect(x, top, Math.max(1, bar), Math.max(1, bottom - top));
		const rms = Math.min(1, waveform.rms[point]) * (WAVE_HEIGHT / 2);
		context.fillStyle = "#a9c4f5";
		context.fillRect(x, middle - rms, Math.max(1, bar), Math.max(1, rms * 2));
	}

	const data = computeSpectrogram({ signal, width: plotWidth, height: plotHeight });
	const image = context.createImageData(plotWidth, plotHeight);
	for (let i = 0; i < data.levels.length; i++) {
		const [r, g, b] = levelColor(data.levels[i]);
		image.data[i * 4] = r;
		image.data[i * 4 + 1] = g;
		image.data[i * 4 + 2] = b;
		image.data[i * 4 + 3] = 255;
	}
	context.putImageData(image, MARGIN.left, plotTop);

	context.font = "11px sans-serif";
	context.fillStyle = "#d6d8e0";
	context.strokeStyle = "rgba(255, 255, 255, 0.14)";
	context.textAlign = "right";
	context.textBaseline = "middle";
	for (const frequency of FREQUENCY_LABELS) {
		if (frequency > data.highestHz) continue;
		const y = plotTop + frequencyToRow({ ...data, frequency, height: plotHeight });
		const label = frequency >= 1000 ? `${frequency / 1000} kHz` : `${frequency} Hz`;
		context.fillText(label, MARGIN.left - 6, Math.max(plotTop + 5, y));
		context.beginPath();
		context.moveTo(MARGIN.left, y);
		context.lineTo(MARGIN.left + plotWidth, y);
		context.stroke();
	}
	context.textAlign = "center";
	context.textBaseline = "top";
	const step = labelStep(duration, plotWidth / 90);
	for (let time = Math.ceil(offset / step) * step; time <= offset + duration + 1e-6; time += step) {
		const x = MARGIN.left + ((time - offset) / Math.max(1e-6, duration)) * plotWidth;
		context.fillText(formatClock(time, step), Math.min(width - 18, x), height - MARGIN.bottom + 6);
		context.beginPath();
		context.moveTo(x, MARGIN.top);
		context.lineTo(x, height - MARGIN.bottom);
		context.stroke();
	}
	return context.getImageData(0, 0, width, height);
}

export async function spectrogramPng(
	options: Parameters<typeof drawSpectrogram>[0],
): Promise<Uint8Array<ArrayBuffer>> {
	const image = drawSpectrogram(options);
	const canvas = new OffscreenCanvas(image.width, image.height);
	canvas.getContext("2d")?.putImageData(image, 0, 0);
	const blob = await canvas.convertToBlob({ type: "image/png" });
	return new Uint8Array(await blob.arrayBuffer());
}
