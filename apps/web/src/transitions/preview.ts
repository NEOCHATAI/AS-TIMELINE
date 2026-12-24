// Small 2D rendering of a transition for the library tiles.

import { drawStill } from "@/packs/stills";
import type { PackItem } from "@/packs/types";
import { fxRenderer, type TransitionPicture } from "@/services/renderer/fx/fx-renderer";
import { drawTransitionMask } from "./mask";
import { drawSampleScene } from "./sample-scene";
import type { LayerChange, TransitionDefinition } from "./types";

export const PREVIEW_SIZE = 120;

let sample: HTMLImageElement | null = null;
let samples: [OffscreenCanvas, OffscreenCanvas] | null = null;
const readyListeners = new Set<() => void>();

/** Calls back once the sample photo has loaded. Returns the way to stop. */
export function onTransitionSamplesReady(listener: () => void): () => void {
	readyListeners.add(listener);
	return () => readyListeners.delete(listener);
}

/** A photo and a landscape: different enough to see who is who. */
function getSamples(): [OffscreenCanvas, OffscreenCanvas] | null {
	if (samples) return samples;
	if (!sample) {
		sample = new Image();
		sample.onload = () => {
			for (const listener of readyListeners) listener();
		};
		sample.src = "/effects/preview.jpg";
	}
	if (!sample.complete || !sample.naturalWidth) return null;

	const photo = sample;
	const make = (draw: (context: OffscreenCanvasRenderingContext2D) => void) => {
		const canvas = new OffscreenCanvas(PREVIEW_SIZE, PREVIEW_SIZE);
		draw(canvas.getContext("2d") as OffscreenCanvasRenderingContext2D);
		return canvas;
	};
	samples = [
		make((context) => context.drawImage(photo, 0, 0, PREVIEW_SIZE, PREVIEW_SIZE)),
		make((context) => drawSampleScene(context, PREVIEW_SIZE, PREVIEW_SIZE)),
	];
	return samples;
}

function drawLayer({
	context,
	picture,
	change,
}: {
	context: CanvasRenderingContext2D;
	picture: OffscreenCanvas;
	change: LayerChange;
}) {
	const size = PREVIEW_SIZE;
	let source: CanvasImageSource = picture;
	if (change.effects?.length) {
		source = fxRenderer.apply({
			source: picture,
			width: size,
			height: size,
			effects: change.effects.map((effect) => ({ ...effect, time: 0.35 })),
		});
	}

	const layer = new OffscreenCanvas(size, size);
	const paint = layer.getContext("2d");
	if (!paint) return;
	paint.save();
	paint.translate(size * (0.5 + (change.dx ?? 0)), size * (0.5 + (change.dy ?? 0)));
	paint.rotate(((change.rotate ?? 0) * Math.PI) / 180);
	paint.scale(change.scale ?? 1, change.scale ?? 1);
	if (change.blur) paint.filter = `blur(${change.blur / 16}px)`;
	paint.drawImage(source, -size / 2, -size / 2, size, size);
	paint.restore();

	if (change.mask) {
		const mask = new OffscreenCanvas(size, size);
		const maskContext = mask.getContext("2d");
		if (maskContext) {
			drawTransitionMask({ ctx: maskContext, shape: change.mask, width: size, height: size });
			paint.globalCompositeOperation = "destination-in";
			paint.drawImage(mask, 0, 0);
		}
	}

	context.globalAlpha = change.opacity ?? 1;
	context.drawImage(layer, 0, 0);
	context.globalAlpha = 1;
}

/** A shader that mixes both samples. False when it isn't ready to run yet. */
function drawShader({
	context,
	item,
	progress,
	pictures,
}: {
	context: CanvasRenderingContext2D;
	item: PackItem;
	progress: number;
	pictures: [OffscreenCanvas, OffscreenCanvas];
}): boolean {
	fxRenderer.prepare(item);
	if (!fxRenderer.isPrepared(item)) return false;
	const [from, to] = pictures.map((picture, index): TransitionPicture => ({ key: `sample-${index}`, black: () => picture, white: null }));
	const result = fxRenderer.transition({
		item,
		params: {},
		progress,
		time: progress,
		width: PREVIEW_SIZE,
		height: PREVIEW_SIZE,
		from,
		to,
	});
	if (result) context.drawImage(result, 0, 0);
	return result !== null;
}

export function drawTransitionPreview({
	context,
	definition,
	progress,
}: {
	context: CanvasRenderingContext2D;
	definition: TransitionDefinition;
	/** 0..1, or "still" for the picture a gallery shows at rest. */
	progress: number | "still";
}): void {
	const pictures = getSamples();
	const { pack } = definition;
	if (pack && progress === "still" && drawStill({ context, type: definition.type, size: PREVIEW_SIZE }) === "drawn") return;
	// While a shader compiles, the tile keeps showing what it had.
	const at = progress === "still" ? (pack?.preview ?? definition.poster ?? 0.5) : progress;
	if (pack && pictures && drawShader({ context, item: pack, progress: at, pictures })) return;
	if (pack && progress !== "still" && drawStill({ context, type: definition.type, size: PREVIEW_SIZE }) === "drawn") return;

	context.fillStyle = "#101317";
	context.fillRect(0, 0, PREVIEW_SIZE, PREVIEW_SIZE);
	if (!pictures) return;

	const frame = pack ? { from: {}, to: { opacity: at } } : definition.at(at);
	drawLayer({ context, picture: pictures[0], change: frame.from });
	drawLayer({ context, picture: pictures[1], change: frame.to });
	if ("flash" in frame && frame.flash) {
		context.globalAlpha = frame.flash.opacity;
		context.fillStyle = frame.flash.color;
		context.fillRect(0, 0, PREVIEW_SIZE, PREVIEW_SIZE);
		context.globalAlpha = 1;
	}
}
