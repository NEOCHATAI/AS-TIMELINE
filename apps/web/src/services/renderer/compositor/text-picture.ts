// Turns a resolved text clip into a texture: what is in it, how big it has to be,
// and where it goes. Still text covers the canvas and is drawn once; moving text
// is cropped to the area it moves in, so each frame draws and uploads less.

import type { EffectPass } from "@/effects/types";
import { blurPasses } from "@/motion/apply";
import { originShift } from "@/motion/resolve-motion";
import { transformPoint, type Matrix } from "@/text/animation/matrix";
import { paintedRegion } from "@/text/draw";
import { renderTextToContext, type ResolvedTextNodeState, type TextNode } from "../nodes/text-node";
import { placeClip, type Camera } from "@/space/camera";
import type { QuadTransformDescriptor, TextureCanvasDrawFn } from "./types";

interface Region {
	left: number;
	top: number;
	width: number;
	height: number;
}

/** Texture sizes move in steps, so an animation doesn't need a new canvas every frame. */
const STEP = 128;
const MAX_TEXTURE = 8192;

export function cropRegion({ box, width, height }: { box: Region; width: number; height: number }): Region {
	const down = (value: number) => Math.floor(value / STEP) * STEP;
	const up = (value: number) => Math.ceil(value / STEP) * STEP;
	const left = Math.min(width, Math.max(0, down(box.left)));
	const top = Math.min(height, Math.max(0, down(box.top)));
	const right = Math.min(width, Math.max(0, up(box.left + box.width)));
	const bottom = Math.min(height, Math.max(0, up(box.top + box.height)));
	return { left, top, width: Math.max(2, right - left), height: Math.max(2, bottom - top) };
}

function canCrop({ resolved, blend }: { resolved: ResolvedTextNodeState; blend: string | undefined }): boolean {
	return (
		resolved.scene.frame !== null &&
		resolved.gpuEffects.length === 0 &&
		resolved.effectPasses.length === 0 &&
		!resolved.transition &&
		(blend ?? "normal") === "normal"
	);
}

/** From the text's own space to the canvas, in the order renderTextToContext applies it. */
function textMatrix({ node, resolved }: { node: TextNode; resolved: ResolvedTextNodeState }): Matrix {
	const { scaleX, scaleY, position, rotate } = resolved.transform;
	const { canvasCenter } = node.params;
	const angle = (rotate * Math.PI) / 180;
	const cos = Math.cos(angle);
	const sin = Math.sin(angle);
	return [scaleX * cos, scaleY * sin, -scaleX * sin, scaleY * cos, position.x + canvasCenter.x, position.y + canvasCenter.y];
}

/** The part of the canvas the text can paint, in canvas pixels. */
function paintedBox({ node, resolved }: { node: TextNode; resolved: ResolvedTextNodeState }): Region {
	const { measuredText, textColor, backgroundColor, scene } = resolved;
	const area = paintedRegion({
		layout: measuredText,
		textColor,
		background: measuredText.resolvedBackground,
		backgroundColor,
		...scene,
	});
	const matrix = textMatrix({ node, resolved });
	const corners = [
		[area.left, area.top],
		[area.left + area.width, area.top],
		[area.left, area.top + area.height],
		[area.left + area.width, area.top + area.height],
	].map(([x, y]) => transformPoint({ matrix, x, y }));
	const left = Math.min(...corners.map(({ x }) => x));
	const top = Math.min(...corners.map(({ y }) => y));
	return {
		left,
		top,
		width: Math.max(...corners.map(({ x }) => x)) - left,
		height: Math.max(...corners.map(({ y }) => y)) - top,
	};
}

/** Text in space can come from outside the canvas, or be seen from close by. */
function spaceRegion({ node, resolved, width, height, camera }: { node: TextNode; resolved: ResolvedTextNodeState; width: number; height: number; camera: Camera }): { region: Region; density: number } | null {
	const { space, transform, gpuEffects, transition } = resolved;
	// These work on a picture the size of the canvas.
	if (!space || gpuEffects.length > 0 || transition) return null;
	const box = paintedBox({ node, resolved });
	const left = Math.max(-2 * width, Math.floor(box.left / STEP) * STEP);
	const top = Math.max(-2 * height, Math.floor(box.top / STEP) * STEP);
	const region: Region = {
		left,
		top,
		width: Math.max(2, Math.min(3 * width, Math.ceil((box.left + box.width) / STEP) * STEP) - left),
		height: Math.max(2, Math.min(3 * height, Math.ceil((box.top + box.height) / STEP) * STEP) - top),
	};
	const { canvasCenter } = node.params;
	const pivot = { x: transform.position.x + canvasCenter.x, y: transform.position.y + canvasCenter.y };
	const { scale } = placeClip({ space, pivot, camera });
	// In halves, so a slow push in doesn't draw the text again on every frame.
	const wanted = Math.min(3, Math.max(1, Math.ceil(scale * 2) / 2));
	return { region, density: Math.min(wanted, MAX_TEXTURE / Math.max(region.width, region.height)) };
}

export function describeTextPicture({ node, width, height, camera }: { node: TextNode; width: number; height: number; camera: Camera }): {
	region: Region;
	/** Texture pixels per canvas pixel. */
	density: number;
	contentHash: string;
	draw: TextureCanvasDrawFn;
} {
	const { resolved } = node;
	const whole: Region = { left: 0, top: 0, width, height };
	if (!resolved) return { region: whole, density: 1, contentHash: "text:none", draw: () => {} };

	const inSpace = spaceRegion({ node, resolved, width, height, camera });
	const density = inSpace?.density ?? 1;
	const region = inSpace
		? inSpace.region
		: canCrop({ resolved, blend: node.params.blendMode })
		? cropRegion({ box: paintedBox({ node, resolved }), width, height })
		: whole;
	// The picture is fully determined by the clip's settings, its measured layout
	// and, while it moves, the moment. Opacity, motion, effects and transitions work
	// on the finished picture, so they stay out and a still text is never drawn twice.
	const { transform, textColor, backgroundColor, measuredText, scene } = resolved;
	const contentHash = `text:${density}:${region.left},${region.top},${region.width}x${region.height}:${width}x${height}:${scene.frame?.key ?? ""}:${JSON.stringify({
		params: node.params,
		resolved: { transform, textColor, backgroundColor, measuredText },
		style: scene.style,
	})}`;
	return {
		region,
		density,
		contentHash,
		draw: (ctx) => {
			ctx.save();
			ctx.scale(density, density);
			ctx.translate(-region.left, -region.top);
			renderTextToContext({ node, ctx });
			ctx.restore();
		},
	};
}

export function placeTextPicture({
	node,
	region,
	width,
	height,
}: {
	node: TextNode;
	region: Region;
	width: number;
	height: number;
}): QuadTransformDescriptor {
	const centerX = region.left + region.width / 2;
	const centerY = region.top + region.height / 2;
	const still: QuadTransformDescriptor = {
		centerX,
		centerY,
		width: region.width,
		height: region.height,
		rotationDegrees: 0,
		flipX: false,
		flipY: false,
	};
	const { resolved } = node;
	const motion = resolved?.motion;
	if (!resolved || !motion) return still;

	// Turn and scale around the middle of the text, not the middle of the canvas.
	const { transform, measuredText } = resolved;
	const { visualRect } = measuredText;
	const middle = transformPoint({
		matrix: textMatrix({ node, resolved }),
		x: visualRect.left + visualRect.width / 2,
		y: visualRect.top + visualRect.height / 2,
	});
	const { x: pivotX, y: pivotY } = middle;
	const pinned = originShift({
		motion,
		size: { width: visualRect.width * transform.scaleX, height: visualRect.height * transform.scaleY },
		baseRotation: 0,
	});
	const { turn: leaning, growth } = resolved.motionSpace ?? { turn: 0, growth: 1 };
	const lean = (leaning * Math.PI) / 180;
	const shift = { x: motion.dx * width * growth + pinned.x, y: motion.dy * height * growth + pinned.y };
	const shiftX = shift.x * Math.cos(lean) - shift.y * Math.sin(lean);
	const shiftY = shift.x * Math.sin(lean) + shift.y * Math.cos(lean);
	const scaleX = motion.scale * motion.scaleX;
	const scaleY = motion.scale * motion.scaleY;
	const turn = (motion.rotate * Math.PI) / 180;
	const offsetX = (centerX - pivotX) * scaleX;
	const offsetY = (centerY - pivotY) * scaleY;
	return {
		...still,
		centerX: pivotX + shiftX + offsetX * Math.cos(turn) - offsetY * Math.sin(turn),
		centerY: pivotY + shiftY + offsetX * Math.sin(turn) + offsetY * Math.cos(turn),
		width: Math.max(0.01, Math.abs(region.width * scaleX)),
		height: Math.max(0.01, Math.abs(region.height * scaleY)),
		rotationDegrees: motion.rotate,
		flipX: scaleX < 0,
		flipY: scaleY < 0,
	};
}

export function textEffectPasses({ node, width, height }: { node: TextNode; width: number; height: number }): EffectPass[][] {
	const passes = node.resolved?.effectPasses ?? [];
	const blur = node.resolved?.motion?.blur ?? 0;
	return blur > 0.5 ? [...passes, blurPasses({ blur, width, height })] : passes;
}
