// Tries an imported shader on a tiny picture before it is installed: does it
// compile, is it fast enough, and does it respect transparency? Its gallery
// still is drawn at the same time, while the shader is compiled anyway.

import { buildDefaults } from "./settings";
import { fxRenderer, type TransitionPicture } from "@/services/renderer/fx/fx-renderer";
import { drawSampleScene } from "@/transitions/sample-scene";
import { PackError, type PackItem } from "./types";

const FULL_HD = 1920 * 1080;
/** Slower than this per 1080p frame and the app would feel stuck. */
const MAX_FRAME_MS = 400;
const STILL_SIZE = 160;

function picture(width: number, height: number, transparent: boolean): OffscreenCanvas {
	const canvas = new OffscreenCanvas(width, height);
	const context = canvas.getContext("2d");
	if (context && !transparent) {
		const gradient = context.createLinearGradient(0, 0, width, height);
		gradient.addColorStop(0, "#d8402a");
		gradient.addColorStop(0.5, "#e8d9b0");
		gradient.addColorStop(1, "#1d4f8c");
		context.fillStyle = gradient;
		context.fillRect(0, 0, width, height);
	}
	return canvas;
}

let photo: Promise<ImageBitmap | null> | undefined;
/** The gallery's sample photo; stills fall back to a gradient without it. */
function samplePhoto(): Promise<ImageBitmap | null> {
	photo ??= fetch("/effects/preview.jpg")
		.then((response) => (response.ok ? response.blob() : Promise.reject(new Error("no sample photo"))))
		.then((blob) => createImageBitmap(blob))
		.catch(() => null);
	return photo;
}

async function toDataUrl(canvas: OffscreenCanvas): Promise<string> {
	const blob = await canvas.convertToBlob({ type: "image/webp", quality: 0.8 });
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result));
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(blob);
	});
}

async function drawStillOf(item: PackItem): Promise<string | undefined> {
	const size = STILL_SIZE;
	const image = await samplePhoto();
	const first = picture(size, size, false);
	if (image) first.getContext("2d")?.drawImage(image, 0, 0, size, size);
	const second = new OffscreenCanvas(size, size);
	const context = second.getContext("2d");
	if (context) drawSampleScene(context, size, size);
	const params = buildDefaults(item.params);
	const frame = { width: size, height: size };
	const side = (key: string, canvas: OffscreenCanvas): TransitionPicture => ({ key: `still:${item.type}:${key}`, black: () => canvas, white: null });
	const drawn =
		item.kind === "effect"
			? fxRenderer.apply({ ...frame, source: first, effects: [{ type: item.type, params, time: 0.8, trial: item }] })
			: fxRenderer.transition({ ...frame, item, params, progress: item.preview ?? 0.5, time: 0.4, from: side("a", first), to: side("b", second) });
	if (!drawn) return undefined;
	const copy = new OffscreenCanvas(size, size);
	copy.getContext("2d")?.drawImage(drawn, 0, 0, size, size);
	return toDataUrl(copy);
}

/** Reading a pixel makes the GPU finish, so the clock tells the truth. */
function readBack(source: CanvasImageSource, width: number, height: number): Uint8ClampedArray {
	const copy = new OffscreenCanvas(width, height);
	const context = copy.getContext("2d", { willReadFrequently: true });
	if (!context) throw new PackError("the picture can't be read back");
	context.drawImage(source, 0, 0, width, height);
	return context.getImageData(0, 0, width, height).data;
}

/** The first complaint of the shader compiler, without its line numbers. */
function readableError(log: string): string {
	const line = log.split("\n").find((text) => /error/i.test(text)) ?? log.split("\n")[0];
	return line.replace(/^ERROR:\s*\d+:\d+:\s*/i, "").slice(0, 160);
}

export async function probeItem(item: PackItem): Promise<PackItem> {
	if (!item.shader) return item;
	const error = fxRenderer.compileError(item);
	if (error) throw new PackError(`the shader doesn't compile: ${readableError(error)}`);

	const params = buildDefaults(item.params);
	const side = (key: string, width: number, height: number): TransitionPicture => ({
		key: `probe:${item.type}:${key}:${width}`,
		black: () => picture(width, height, false),
		white: null,
	});
	const draw = (width: number, height: number, transparent = false) => {
		const result =
			item.kind === "effect"
				? fxRenderer.apply({ source: picture(width, height, transparent), width, height, effects: [{ type: item.type, params, time: 0.5, trial: item }] })
				: fxRenderer.transition({ item, params, progress: 0.5, time: 0.5, width, height, from: side("a", width, height), to: side("b", width, height) });
		if (!result) throw new PackError("the shader can't run on this graphics card");
		return readBack(result, width, height);
	};
	const timed = (width: number, height: number) => {
		draw(width, height);
		const started = performance.now();
		draw(width, height);
		return performance.now() - started;
	};

	try {
		// Start tiny, so a runaway shader is caught before it can hang the GPU.
		if (timed(48, 48) > 150) throw new PackError("the shader is far too slow");
		const [width, height] = [480, 270];
		const frame = (timed(width, height) * FULL_HD) / (width * height);
		if (frame > MAX_FRAME_MS * 1.5) throw new PackError(`the shader is too slow (about ${Math.round(frame)} ms a frame)`);

		let checked = item;
		if (item.kind === "effect" && !item.shader.generator) {
			const data = draw(16, 16, true);
			let alpha = 0;
			for (let i = 3; i < data.length; i += 4) alpha += data[i];
			// Paints where there was nothing: give it the clip's own transparency.
			if (alpha / (data.length / 4) > 5) checked = { ...item, shader: { ...item.shader, keepAlpha: true } };
		}
		// A missing still only costs the gallery a live drawing later.
		return { ...checked, thumbnail: await drawStillOf(checked).catch(() => undefined) };
	} finally {
		fxRenderer.forget(item.type);
	}
}
