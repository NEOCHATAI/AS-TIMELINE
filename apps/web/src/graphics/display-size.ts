// Every graphic becomes a square texture that the compositor stretches over its
// place on the canvas. Drawing the shape at the size it will be seen and scaling
// that up into the texture means the compositor samples it back pixel for pixel:
// a 12 px bar stays crisp and a small circle stays smooth.

import type { ParamValues } from "@/params";
import type { Transform } from "@/rendering";
import { GRAPHIC_UNITS, type GraphicDefinition } from "./types";

const SCALE_X = "render.scaleX";
const SCALE_Y = "render.scaleY";
const PIXELS_X = "render.pixelsX";
const PIXELS_Y = "render.pixelsY";

const readNumber = ({ params, key, fallback }: { params: ParamValues; key: string; fallback: number }) => {
	const value = params[key];
	return typeof value === "number" && Number.isFinite(value) ? value : fallback;
};

const tidy = (value: number) => Math.round(value * 10_000) / 10_000;
/** Rounds up in steps of about 19%, so a slowly growing clip isn't redrawn every frame. */
const step = (pixels: number) => Math.ceil(2 ** (Math.ceil(Math.log2(Math.max(1, pixels)) * 4) / 4));

/** Tells the drawing code how large the graphic is on the canvas right now. */
export function displaySizeParams({
	definition,
	transform,
	motionScale,
	canvas,
}: {
	definition: GraphicDefinition;
	transform: Transform;
	/** Uniform scale added by motion presets: it zooms the finished shape. */
	motionScale: number;
	canvas: { width: number; height: number };
}): ParamValues {
	const unit = Math.min(canvas.width, canvas.height) / GRAPHIC_UNITS;
	const zoom = Math.max(0.0001, Math.abs(motionScale));
	const x = Math.abs(transform.scaleX) / zoom;
	const y = Math.abs(transform.scaleY) / zoom;
	if (!definition.responsive) {
		return { [PIXELS_X]: step(x * zoom * GRAPHIC_UNITS * unit), [PIXELS_Y]: step(y * zoom * GRAPHIC_UNITS * unit) };
	}
	const detail = Math.max(1, Math.ceil(zoom * 4) / 4);
	return {
		[SCALE_X]: tidy(x),
		[SCALE_Y]: tidy(y),
		[PIXELS_X]: Math.ceil(x * GRAPHIC_UNITS * unit * detail),
		[PIXELS_Y]: Math.ceil(y * GRAPHIC_UNITS * unit * detail),
	};
}

export function drawAtDisplaySize({ definition }: { definition: GraphicDefinition }): GraphicDefinition {
	return {
		...definition,
		render({ ctx, params, width, height }) {
			const scale = definition.defaultScale ?? { x: 1, y: 1 };
			const largest = Math.max(scale.x, scale.y);
			const unitsX = definition.responsive ? GRAPHIC_UNITS * readNumber({ params, key: SCALE_X, fallback: scale.x }) : GRAPHIC_UNITS;
			const unitsY = definition.responsive ? GRAPHIC_UNITS * readNumber({ params, key: SCALE_Y, fallback: scale.y }) : GRAPHIC_UNITS;
			if (unitsX <= 0 || unitsY <= 0) return;

			// Without a place on a canvas this is a gallery tile: fit the shape inside it.
			const isTile = params[PIXELS_X] === undefined;
			const tileX = isTile ? scale.x / largest : 1;
			const tileY = isTile ? scale.y / largest : 1;
			const pixelsX = Math.max(1, Math.min(width, Math.round(readNumber({ params, key: PIXELS_X, fallback: width * tileX }))));
			const pixelsY = Math.max(1, Math.min(height, Math.round(readNumber({ params, key: PIXELS_Y, fallback: height * tileY }))));

			const paint = (target: typeof ctx) => {
				target.save();
				target.scale(pixelsX / unitsX, pixelsY / unitsY);
				definition.render({ ctx: target, params, width: unitsX, height: unitsY });
				target.restore();
			};
			ctx.clearRect(0, 0, width, height);
			if (pixelsX === width && pixelsY === height) {
				paint(ctx);
				return;
			}
			const canvas = makeCanvas({ width: pixelsX, height: pixelsY });
			const context = canvas.getContext("2d") as typeof ctx | null;
			if (!context) return;
			paint(context);
			if (isTile) {
				ctx.drawImage(canvas, (width - pixelsX) / 2, (height - pixelsY) / 2);
				return;
			}
			ctx.imageSmoothingEnabled = true;
			ctx.imageSmoothingQuality = "low";
			ctx.drawImage(canvas, 0, 0, pixelsX, pixelsY, 0, 0, width, height);
		},
	};
}

export function makeCanvas({ width, height }: { width: number; height: number }): OffscreenCanvas | HTMLCanvasElement {
	if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	return canvas;
}
