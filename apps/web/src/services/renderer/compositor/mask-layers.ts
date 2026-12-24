// What a clip's masks add to its layer: the picture it is cut out with, and the
// line along their edges.

import { getMaskDefinition } from "@/masks";
import { isPlainMask } from "@/masks/resolve";
import type { Mask } from "@/masks/types";
import type { CanvasRenderer } from "../canvas-renderer";
import { createCanvasSurface } from "../canvas-utils";
import { fullCanvasLayer } from "./layer-style";
import { drawMasks, drawMovedStroke, drawShape, onCanvas, withMovedEdge } from "./mask-picture";
import type { FrameItemDescriptor, LayerMaskDescriptor, QuadTransformDescriptor, TextureCanvasDrawFn, TextureUploadDescriptor } from "./types";

type Context = Parameters<TextureCanvasDrawFn>[0];

export function buildMaskLayers({
	masks,
	renderer,
	path,
	transform,
	textures,
}: {
	masks: readonly Mask[];
	renderer: CanvasRenderer;
	path: string;
	transform: QuadTransformDescriptor;
	textures: Map<string, TextureUploadDescriptor>;
}): {
	mask: LayerMaskDescriptor | null;
	strokeLayer: FrameItemDescriptor | null;
} {
	const [only, ...more] = masks;
	if (!only) return { mask: null, strokeLayer: null };
	const { width, height } = renderer;
	const place = `${transformHash(transform)}:${width}x${height}`;
	const add = ({ name, contentHash, draw }: { name: string; contentHash: string; draw: TextureCanvasDrawFn }): string => {
		const id = `${path}:${name}`;
		textures.set(id, { kind: "rendered", id, contentHash, width, height, draw });
		return id;
	};

	let mask: LayerMaskDescriptor;
	if (more.length === 0 && isPlainMask(only)) {
		const { type, params } = only;
		const textureId = add({
			name: "mask",
			contentHash: `mask:${type}:${JSON.stringify(params)}:${place}`,
			draw: (ctx) => {
				const { canvas, context } = createCanvasSurface({ width: Math.round(transform.width), height: Math.round(transform.height) });
				drawShape({ mask: only, context, width: transform.width, height: transform.height });
				drawTransformedCanvas({ ctx, source: canvas, transform });
			},
		});
		// Shapes that draw their own soft edge must not get another one from the engine.
		const isSoftByItself = getMaskDefinition(type).renderer.body.kind === "drawWithFeather";
		mask = { textureId, feather: isSoftByItself ? 0 : params.feather, inverted: params.inverted };
	} else {
		const textureId = add({
			name: "mask",
			contentHash: `masks:${JSON.stringify(masks)}:${place}`,
			draw: (context) => drawMasks({ context, masks, spot: onCanvas({ width, height, transform }) }),
		});
		mask = { textureId, feather: 0, inverted: false };
	}

	const lined = masks.filter(({ type, params }) => params.strokeWidth > 0 && getMaskDefinition(type).renderer.stroke);
	if (lined.length === 0) return { mask, strokeLayer: null };
	const textureId = add({
		name: "mask-stroke",
		contentHash: `stroke:${JSON.stringify(lined)}:${place}`,
		draw: (ctx) => {
			for (const one of lined) drawStroke({ mask: one, ctx, transform, width, height });
		},
	});
	return { mask, strokeLayer: fullCanvasLayer({ textureId, renderer, opacity: 1 }) };
}

function drawStroke({
	mask,
	ctx,
	transform,
	width,
	height,
}: {
	mask: Mask;
	ctx: Context;
	transform: QuadTransformDescriptor;
	width: number;
	height: number;
}): void {
	const moved = withMovedEdge({ mask, box: transform });
	const { stroke } = getMaskDefinition(mask.type).renderer;
	if (!moved || !stroke) return;
	if (moved.left !== 0) {
		drawMovedStroke({ mask, spot: onCanvas({ width, height, transform }), context: ctx });
		return;
	}
	const { params } = moved.mask;
	const { canvas, context } = createCanvasSurface({ width: Math.round(transform.width), height: Math.round(transform.height) });
	const size = { resolvedParams: params, width: transform.width, height: transform.height };
	if (stroke.kind === "renderStroke") {
		stroke.renderStroke({ ...size, ctx: context });
	} else {
		context.strokeStyle = params.strokeColor;
		context.lineWidth = params.strokeWidth;
		context.stroke(stroke.buildStrokePath(size));
	}
	drawTransformedCanvas({ ctx, source: canvas, transform });
}

function drawTransformedCanvas({ ctx, source, transform }: { ctx: Context; source: CanvasImageSource; transform: QuadTransformDescriptor }): void {
	const x = transform.centerX - transform.width / 2;
	const y = transform.centerY - transform.height / 2;
	const flipX = transform.flipX ? -1 : 1;
	const flipY = transform.flipY ? -1 : 1;

	ctx.save();
	if (transform.rotationDegrees !== 0 || flipX !== 1 || flipY !== 1) {
		ctx.translate(transform.centerX, transform.centerY);
		ctx.rotate((transform.rotationDegrees * Math.PI) / 180);
		ctx.scale(flipX, flipY);
		ctx.translate(-transform.centerX, -transform.centerY);
	}
	ctx.drawImage(source, x, y, transform.width, transform.height);
	ctx.restore();
}

function transformHash(transform: QuadTransformDescriptor): string {
	return `${transform.centerX}:${transform.centerY}:${transform.width}:${transform.height}:${transform.rotationDegrees}:${transform.flipX ? 1 : 0}:${transform.flipY ? 1 : 0}`;
}
