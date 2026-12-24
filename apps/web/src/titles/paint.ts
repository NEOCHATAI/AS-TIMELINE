// Draws title clips straight onto a 2D canvas with the same text, shape and motion
// code the renderer uses. For gallery thumbnails; the preview and export go through
// the real renderer.

import { getGraphicDefinition, prepareGraphicParams, resolveGraphicParams } from "@/graphics";
import { makeCanvas } from "@/graphics/display-size";
import { hasMotion, moveTransform, originShift, resolveMotion, TICKS_PER_SECOND } from "@/motion/resolve-motion";
import { STILL } from "@/motion/types";
import type { ParamValues } from "@/params";
import { buildDefaultParamValues, getBuiltInElementParams } from "@/params/registry";
import type { Transform } from "@/rendering";
import { drawText } from "@/text/draw";
import { getTextMeasurementContext, measureTextElement } from "@/text/measure-element";
import { resolveTextScene } from "@/text/scene";
import type { TextElement } from "@/timeline";
import type { MeasureText } from "./layout";
import type { CanvasSize, TitleClip } from "./types";

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

let textDefaults: ParamValues | null = null;

export function completeTextParams(params: ParamValues): ParamValues {
	textDefaults ??= buildDefaultParamValues(getBuiltInElementParams({ type: "text" }));
	return { ...textDefaults, ...params };
}

const number = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);

function transformOf(params: ParamValues): Transform {
	return {
		position: { x: number(params["transform.positionX"], 0), y: number(params["transform.positionY"], 0) },
		scaleX: number(params["transform.scaleX"], 1),
		scaleY: number(params["transform.scaleY"], 1),
		rotate: number(params["transform.rotate"], 0),
	};
}

/** The measuring the layout needs, with real fonts. */
export const measureTitleText: MeasureText = ({ params, canvas }) => {
	const ctx = getTextMeasurementContext();
	const { block, lines, fontString } = measureTextElement({
		element: { params: completeTextParams(params) } as TextElement,
		canvasHeight: canvas.height,
		localTime: 0,
		ctx,
	});
	ctx.save();
	ctx.font = fontString;
	ctx.textBaseline = "middle";
	const { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = ctx.measureText("H");
	ctx.restore();
	return { width: block.maxWidth, lines: lines.length, up, down };
};

/** Draws on a layer of its own when the whole clip is faded or blurred. */
function onLayer({ ctx, opacity, blur, paint }: { ctx: Context; opacity: number; blur: number; paint: (target: Context) => void }) {
	if (opacity <= 0.002) return;
	if (opacity > 0.998 && blur < 0.3) {
		paint(ctx);
		return;
	}
	const layer = makeCanvas({ width: ctx.canvas.width, height: ctx.canvas.height });
	const target = layer.getContext("2d") as Context | null;
	if (!target) return;
	target.setTransform(ctx.getTransform());
	paint(target);
	ctx.save();
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.globalAlpha = opacity;
	if (blur >= 0.3) ctx.filter = `blur(${blur.toFixed(2)}px)`;
	ctx.drawImage(layer, 0, 0);
	ctx.restore();
}

function paintText({ ctx, clip, canvas, localTime }: { ctx: Context; clip: TitleClip; canvas: CanvasSize; localTime: number }) {
	const params = completeTextParams(clip.params);
	const duration = clip.duration * TICKS_PER_SECOND;
	const layout = measureTextElement({ element: { params } as TextElement, canvasHeight: canvas.height, localTime, ctx });
	const scene = resolveTextScene({ ctx, layout, params, localTime, duration });
	const motion = hasMotion({ params }) ? resolveMotion({ params, localTime, duration }) : STILL;
	const { position, scaleX, scaleY, rotate } = transformOf(params);
	const { visualRect } = layout;
	const middle = { x: visualRect.left + visualRect.width / 2, y: visualRect.top + visualRect.height / 2 };
	const pinned = originShift({
		motion,
		size: { width: visualRect.width * scaleX, height: visualRect.height * scaleY },
		baseRotation: 0,
	});
	onLayer({
		ctx,
		opacity: number(params.opacity, 1) * Math.min(1, Math.max(0, motion.opacity)),
		blur: (motion.blur / 100) * canvas.height * 0.04 * ctx.getTransform().a,
		paint: (target) => {
			target.save();
			target.translate(canvas.width / 2 + position.x, canvas.height / 2 + position.y);
			if (motion !== STILL) {
				const x = middle.x * scaleX;
				const y = middle.y * scaleY;
				target.translate(x + motion.dx * canvas.width + pinned.x, y + motion.dy * canvas.height + pinned.y);
				target.rotate((motion.rotate * Math.PI) / 180);
				target.scale(motion.scale * motion.scaleX, motion.scale * motion.scaleY);
				target.translate(-x, -y);
			}
			target.scale(scaleX, scaleY);
			if (rotate) target.rotate((rotate * Math.PI) / 180);
			drawText({
				ctx: target,
				layout,
				textColor: String(params.color),
				background: layout.resolvedBackground,
				backgroundColor: String(params["background.color"]),
				...scene,
			});
			target.restore();
		},
	});
}

function paintGraphic({ ctx, clip, canvas, localTime }: { ctx: Context; clip: TitleClip; canvas: CanvasSize; localTime: number }) {
	const definitionId = clip.definitionId ?? "rectangle";
	const definition = getGraphicDefinition({ definitionId });
	const duration = clip.duration * TICKS_PER_SECOND;
	const { params } = clip;
	const motion = hasMotion({ params }) ? resolveMotion({ params, localTime, duration }) : STILL;
	const side = Math.min(canvas.width, canvas.height);
	const base = transformOf(params);
	const transform = moveTransform({
		transform: base,
		motion,
		canvas,
		size: { width: side * base.scaleX, height: side * base.scaleY },
	});
	const width = side * transform.scaleX;
	const height = side * transform.scaleY;
	if (Math.abs(width) < 0.5 || Math.abs(height) < 0.5) return;

	const zoom = ctx.getTransform().a;
	const pixels = Math.min(1024, Math.ceil(Math.max(Math.abs(width), Math.abs(height)) * zoom));
	const picture = makeCanvas({ width: pixels, height: pixels });
	const pen = picture.getContext("2d") as Context | null;
	if (!pen) return;
	definition.render({
		ctx: pen,
		params: prepareGraphicParams({
			definitionId,
			params: resolveGraphicParams({ definition, params }),
			transform,
			motionScale: motion.scale,
			canvas: { width: canvas.width * zoom, height: canvas.height * zoom },
			seconds: localTime / TICKS_PER_SECOND,
			duration: clip.duration,
		}),
		width: pixels,
		height: pixels,
	});
	onLayer({
		ctx,
		opacity: number(params.opacity, 1) * Math.min(1, Math.max(0, motion.opacity)),
		blur: (motion.blur / 100) * canvas.height * 0.04 * zoom,
		paint: (target) => {
			target.save();
			target.translate(canvas.width / 2 + transform.position.x, canvas.height / 2 + transform.position.y);
			target.rotate((transform.rotate * Math.PI) / 180);
			target.scale(Math.sign(width), Math.sign(height));
			target.drawImage(picture, -Math.abs(width) / 2, -Math.abs(height) / 2, Math.abs(width), Math.abs(height));
			target.restore();
		},
	});
}

/** The part of the canvas the clips cover at rest, or null when they fill it. */
export function titleBounds({ clips, canvas }: { clips: readonly TitleClip[]; canvas: CanvasSize }): { x: number; y: number; width: number; height: number } | null {
	const ctx = getTextMeasurementContext();
	let [left, top, right, bottom] = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
	for (const { type, params } of clips) {
		const { position, scaleX, scaleY } = transformOf(params);
		const side = Math.min(canvas.width, canvas.height);
		const rect =
			type === "text"
				? measureTextElement({ element: { params: completeTextParams(params) } as TextElement, canvasHeight: canvas.height, localTime: 0, ctx }).visualRect
				: { left: (-side * scaleX) / 2, top: (-side * scaleY) / 2, width: side * scaleX, height: side * scaleY };
		const x = canvas.width / 2 + position.x + rect.left;
		const y = canvas.height / 2 + position.y + rect.top;
		left = Math.min(left, x);
		top = Math.min(top, y);
		right = Math.max(right, x + rect.width);
		bottom = Math.max(bottom, y + rect.height);
	}
	if (!(right > left) || right - left >= canvas.width * 0.98) return null;
	left = Math.max(0, left);
	top = Math.max(0, top);
	return { x: left, y: top, width: Math.min(canvas.width, right) - left, height: Math.min(canvas.height, bottom) - top };
}

/** Draws the clips visible at `seconds`, first one at the back, in canvas pixels. */
export function paintTitle({ ctx, clips, canvas, seconds }: { ctx: Context; clips: TitleClip[]; canvas: CanvasSize; seconds: number }): void {
	for (const clip of clips) {
		const local = seconds - clip.start;
		if (local < 0 || local >= clip.duration) continue;
		const args = { ctx, clip, canvas, localTime: Math.round(local * TICKS_PER_SECOND) };
		if (clip.type === "text") paintText(args);
		else paintGraphic(args);
	}
}
