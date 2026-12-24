// Draws masks: each shape with its own soft or moved edge, then all of them
// joined into one picture of what may be seen. The engine can soften the edge
// of one mask by itself; everything beyond that happens here.

import { getMaskDefinition } from "@/masks";
import { withParams } from "@/masks/resolve";
import type { Mask, MaskMode } from "@/masks/types";
import { scratch } from "../canvas-utils";
import { pictureKit } from "../picture/shared-kit";
import type { QuadTransformDescriptor } from "./types";

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** What masks are drawn on: the canvas, or the clip's own picture. */
export interface MaskSpot {
	width: number;
	height: number;
	/** The clip's size on the canvas. Masks are measured against it. */
	box: { width: number; height: number };
	/** From that box to here. */
	matrix: readonly [number, number, number, number, number, number];
	/** Pixels here for each pixel of the canvas. */
	density: number;
}

export function onCanvas({ width, height, transform }: { width: number; height: number; transform: QuadTransformDescriptor }): MaskSpot {
	const { centerX, centerY, width: across, height: down, rotationDegrees, flipX, flipY } = transform;
	const angle = (rotationDegrees * Math.PI) / 180;
	const [x, y] = [flipX ? -1 : 1, flipY ? -1 : 1];
	const [a, b, c, d] = [Math.cos(angle) * x, Math.sin(angle) * x, -Math.sin(angle) * y, Math.cos(angle) * y];
	return {
		width,
		height,
		box: { width: across, height: down },
		matrix: [a, b, c, d, centerX - (a * across + c * down) / 2, centerY - (b * across + d * down) / 2],
		density: 1,
	};
}

/** Steps of about two percent: a clip that slowly grows isn't drawn again for every frame. */
const DENSITY_STEPS = 32;

/** For masks inside the clip's picture, with no more detail than is seen on the canvas. */
export function inPicture({ width, height, box }: { width: number; height: number; box: { width: number; height: number } }): MaskSpot {
	const filmed = 2 ** (Math.round(Math.log2(width / Math.max(1, box.width)) * DENSITY_STEPS) / DENSITY_STEPS);
	const shown = { width: width / filmed, height: ((width / filmed) * box.height) / Math.max(1, box.width) };
	const share = Math.min(1, 1 / filmed);
	const size = { width: Math.max(1, Math.round(width * share)), height: Math.max(1, Math.round(height * share)) };
	return { ...size, box: shown, matrix: [size.width / shown.width, 0, 0, size.height / shown.height, 0, 0], density: size.width / shown.width };
}

/** The mask's plain shape in white, in a box of this size. */
export function drawShape({ mask, context, width, height }: { mask: Mask; context: Context; width: number; height: number }): void {
	const { body } = getMaskDefinition(mask.type).renderer;
	const { params } = mask;
	const exact = { resolvedParams: params, width, height };
	const rounded = { ...exact, width: Math.round(width), height: Math.round(height), ctx: context };
	context.fillStyle = "white";
	if (body.kind === "fillPath") context.fill(body.buildPath(exact));
	else if (body.kind === "drawOpaque") body.drawOpaque(rounded);
	else if (params.feather === 0 && body.opaqueFastPath) context.fill(body.opaqueFastPath.buildPath(exact));
	else body.drawWithFeather({ ...rounded, feather: params.feather });
}

/** Moves the edge by the mask's settings where they can. Null when nothing is left of it. */
export function withMovedEdge({ mask, box }: { mask: Mask; box: MaskSpot["box"] }): { mask: Mask; left: number } | null {
	const by = mask.params.expansion ?? 0;
	const { renderer } = getMaskDefinition(mask.type);
	if (by === 0 || !renderer.grow) return { mask, left: by };
	const params = renderer.grow({ resolvedParams: mask.params, by, ...box });
	return params && { mask: withParams(mask, { ...params, expansion: 0 }), left: 0 };
}

/** Room around the picture, for edges just outside it that reach in. */
const PADS = [32, 128, 512, 1024];
const padFor = (reach: number) => PADS.find((pad) => pad >= reach + 2) ?? (PADS.at(-1) as number);

function paintShape({ mask, spot, to }: { mask: Mask; spot: MaskSpot; to: Context }): void {
	const { width, height, box, matrix, density } = spot;
	const moved = withMovedEdge({ mask, box });
	if (!moved) return;
	const isSoftByItself = getMaskDefinition(mask.type).renderer.body.kind === "drawWithFeather";
	const soft = isSoftByItself ? 0 : (mask.params.feather / 2) * density;
	const grow = moved.left * density;
	const reach = soft + Math.abs(grow);
	const pad = reach > 0 ? padFor(reach) : 0;
	const shape = scratch({ name: "mask:shape", width: width + 2 * pad, height: height + 2 * pad });
	const [a, b, c, d, e, f] = matrix;
	shape.setTransform(a, b, c, d, e + pad, f + pad);
	drawShape({ mask: moved.mask, context: shape, ...box });
	const edged = pad > 0 && drawEdge({ shape: shape.canvas, width, height, pad, reach, soft, grow });
	if (edged) to.drawImage(edged, 0, 0);
	else to.drawImage(shape.canvas, -pad, -pad);
}

const JOINS: Record<MaskMode, GlobalCompositeOperation> = { add: "source-over", subtract: "destination-out", intersect: "destination-in" };

/** What is left of the clip after all masks, in white on an empty canvas. */
export function drawMasks({ context, masks, spot }: { context: Context; masks: readonly Mask[]; spot: MaskSpot }): void {
	const { width, height } = spot;
	context.save();
	context.fillStyle = "white";
	// Nothing comes before the first mask: taking away or overlapping starts from the whole clip.
	if ((masks[0]?.mode ?? "add") !== "add") context.fillRect(0, 0, width, height);
	for (const mask of masks) {
		const { inverted, opacity = 1 } = mask.params;
		const one = scratch({ name: "mask:one", width, height });
		paintShape({ mask, spot, to: one });
		if (inverted) {
			one.globalCompositeOperation = "source-out";
			one.fillStyle = "white";
			one.fillRect(0, 0, width, height);
		}
		context.globalCompositeOperation = JOINS[mask.mode ?? "add"];
		context.globalAlpha = Math.min(1, Math.max(0, opacity));
		context.drawImage(one.canvas, 0, 0);
	}
	context.restore();
}

/** A line along an edge that was moved further than the shape's settings can say. */
export function drawMovedStroke({ mask, spot, context }: { mask: Mask; spot: MaskSpot; context: Context }): void {
	const { width, height, box, matrix, density } = spot;
	const { strokeWidth, strokeColor, strokeAlign, expansion = 0 } = mask.params;
	const band = (strokeWidth / 2) * density;
	const middle = { inside: band, center: 0, outside: -band }[strokeAlign];
	const grow = expansion * density;
	const reach = Math.abs(grow) + 2 * band;
	const pad = padFor(reach);
	const shape = scratch({ name: "mask:shape", width: width + 2 * pad, height: height + 2 * pad });
	const [a, b, c, d, e, f] = matrix;
	shape.setTransform(a, b, c, d, e + pad, f + pad);
	drawShape({ mask, context: shape, ...box });
	const edged = drawEdge({ shape: shape.canvas, width, height, pad, reach, soft: 0, grow, line: { band, middle } });
	if (!edged) return;
	const line = scratch({ name: "mask:one", width, height });
	line.drawImage(edged, 0, 0);
	line.globalCompositeOperation = "source-in";
	line.fillStyle = strokeColor;
	line.fillRect(0, 0, width, height);
	context.drawImage(line.canvas, 0, 0);
}

// Every pixel learns where the nearest bit of edge is, by asking around in ever
// smaller steps (jump flooding). A place is kept in four bytes, so this runs on
// any graphics card; all ones means none was found.
const PLACES = `
uniform vec2 u_size;
const float NONE = 60000.0;
vec4 kept(ivec2 p) { return vec4(floor(vec2(p) / 256.0), mod(vec2(p), 256.0)) / 255.0; }
vec2 placeOf(vec4 found) {
	vec4 bytes = floor(found * 255.0 + 0.5);
	return bytes.xy * 256.0 + bytes.zw;
}`;

const FIND_EDGE = `${PLACES}
uniform sampler2D u_shape;
float at(ivec2 p) { return texelFetch(u_shape, clamp(p, ivec2(0), ivec2(u_size) - 1), 0).a; }
void main() {
	ivec2 p = ivec2(v_uv * u_size);
	float here = at(p);
	bool isEdge = here > 0.004 && here < 0.996;
	if (here >= 0.996) {
		float least = min(min(at(p + ivec2(1, 0)), at(p - ivec2(1, 0))), min(at(p + ivec2(0, 1)), at(p - ivec2(0, 1))));
		isEdge = least <= 0.004;
	}
	colour = isEdge ? kept(p) : vec4(1.0);
}`;

const ASK_AROUND = `${PLACES}
uniform sampler2D u_near;
uniform float u_step;
void main() {
	ivec2 p = ivec2(v_uv * u_size);
	vec4 best = vec4(1.0);
	float nearest = 1e9;
	for (int y = -1; y <= 1; y++) {
		for (int x = -1; x <= 1; x++) {
			ivec2 q = p + ivec2(x, y) * int(u_step);
			if (any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, ivec2(u_size)))) continue;
			vec4 found = texelFetch(u_near, q, 0);
			vec2 place = placeOf(found);
			float away = distance(vec2(p), place);
			if (place.x > NONE || away >= nearest) continue;
			nearest = away;
			best = found;
		}
	}
	colour = best;
}`;

// How much of an edge pixel is covered says where in it the edge runs, which
// keeps moved edges as smooth as the ones the browser draws.
const DRAW_EDGE = `${PLACES}
uniform sampler2D u_shape;
uniform sampler2D u_near;
uniform float u_pad;
uniform float u_soft;
uniform float u_grow;
uniform float u_band;
uniform float u_middle;
void main() {
	ivec2 p = ivec2(v_uv * (u_size - 2.0 * u_pad)) + int(u_pad);
	float side = texelFetch(u_shape, p, 0).a > 0.5 ? 1.0 : -1.0;
	vec2 place = placeOf(texelFetch(u_near, p, 0));
	float inside = place.x > NONE ? side * 100000.0 : side * distance(vec2(p), place) + texelFetch(u_shape, ivec2(place), 0).a - 0.5;
	inside += u_grow;
	float shown = u_soft > 0.5 ? smoothstep(-u_soft, u_soft, inside) : clamp(inside + 0.5, 0.0, 1.0);
	if (u_band > 0.0) shown = clamp(u_band + 0.5 - abs(inside - u_middle), 0.0, 1.0);
	colour = vec4(shown);
}`;

let shapes = 0;

/** Draws a shape with its edge softened or moved. The canvas is reused. Null when this computer can't. */
function drawEdge({
	shape,
	width,
	height,
	pad,
	reach,
	soft,
	grow,
	line,
}: {
	/** Larger than what is drawn by `pad` on every side. */
	shape: OffscreenCanvas;
	width: number;
	height: number;
	pad: number;
	/** Pixels from the edge that matter. */
	reach: number;
	/** Half the width of the soft edge. */
	soft: number;
	grow: number;
	/** Draws a line along the edge instead of filling the shape. */
	line?: { band: number; middle: number };
}): OffscreenCanvas | null {
	if (!pictureKit.start()) return null;
	const size = { width: shape.width, height: shape.height };
	const u_size = [size.width, size.height];
	const u_shape = pictureKit.upload({ key: "mask:shape", source: shape, version: `mask:${++shapes}` });
	let [near, next] = ["mask:near", "mask:next"].map((key) => pictureKit.surface({ key, ...size }));
	let isDrawn = pictureKit.draw({ shader: FIND_EDGE, to: near, textures: { u_shape }, uniforms: { u_size } });
	// The last step is taken twice: it mends the few places the big steps got wrong.
	for (const u_step of [...stepsFor(reach), 1]) {
		isDrawn &&= pictureKit.draw({ shader: ASK_AROUND, to: next, textures: { u_near: near.texture }, uniforms: { u_size, u_step } });
		[near, next] = [next, near];
	}
	pictureKit.resize({ width, height });
	isDrawn &&= pictureKit.draw({
		shader: DRAW_EDGE,
		to: null,
		textures: { u_shape, u_near: near.texture },
		uniforms: { u_size, u_pad: pad, u_soft: soft, u_grow: grow, u_band: line?.band ?? 0, u_middle: line?.middle ?? 0 },
	});
	return isDrawn ? pictureKit.canvas : null;
}

/** Halving steps that together get `reach` pixels far. */
export function stepsFor(reach: number): number[] {
	const first = 2 ** Math.max(0, Math.ceil(Math.log2(reach + 2)) - 1);
	return Array.from({ length: Math.log2(first) + 1 }, (_, index) => first / 2 ** index);
}
