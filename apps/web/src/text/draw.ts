// Draws text with its styling (gradient, strokes, shadow, glow) and, when it is
// moving, every piece in its own place. Each layer is drawn for the whole text
// before the next one, so neighbours overlap the same way moving and still.

import type { DrawPiece, TextBar, TextFrame } from "./animation/resolve";
import { IDENTITY, type Matrix } from "./animation/matrix";
import { mixColors, withAlpha } from "./color";
import { getTextDecorationBar, setCanvasLetterSpacing, type TextCanvasContext } from "./layout";
import {
	drawMeasuredTextLayout,
	getLineY,
	resolveBackgroundBox,
	type MeasuredTextLayout,
	type ResolvedTextBackgroundLike,
} from "./primitives";
import { isPlainStyle, styleReach, type TextStyle } from "./style";

interface TextPaint {
	layout: MeasuredTextLayout;
	style: TextStyle;
	textColor: string;
	background?: ResolvedTextBackgroundLike | null;
	backgroundColor?: string;
	frame: TextFrame | null;
}

/** Scratch canvases, reused between frames and grown when a text needs more room. */
const scratch: OffscreenCanvas[] = [];

function scratchContext({ slot, width, height }: { slot: number; width: number; height: number }): OffscreenCanvasRenderingContext2D {
	let canvas = scratch[slot];
	if (!canvas || canvas.width < width || canvas.height < height) {
		canvas = new OffscreenCanvas(Math.max(width, canvas?.width ?? 0), Math.max(height, canvas?.height ?? 0));
		scratch[slot] = canvas;
	}
	const context = canvas.getContext("2d");
	if (!context) throw new Error("Failed to create a text canvas");
	context.setTransform(1, 0, 0, 1, 0, 0);
	context.globalAlpha = 1;
	context.globalCompositeOperation = "source-over";
	context.filter = "none";
	context.shadowColor = "transparent";
	// A little more than asked: scaled drawing also samples the pixels next to the edge.
	context.clearRect(0, 0, width + 2, height + 2);
	return context;
}

function stillPieces(layout: MeasuredTextLayout): DrawPiece[] {
	const { textAlign } = layout;
	return layout.lines.map((text, index) => {
		const { width } = layout.lineMetrics[index];
		return {
			text,
			x: textAlign === "left" ? 0 : textAlign === "right" ? -width : -width / 2,
			y: getLineY({ layout, index }),
			width,
			line: index,
			matrix: IDENTITY,
			opacity: 1,
			blur: 0,
			split: 0,
			clip: false,
			isSpace: false,
		};
	});
}

function setFont({ ctx, layout }: { ctx: TextCanvasContext; layout: MeasuredTextLayout }) {
	ctx.font = layout.fontString;
	ctx.textAlign = "left";
	ctx.textBaseline = "middle";
	ctx.lineJoin = "round";
	ctx.lineCap = "round";
	ctx.miterLimit = 2;
	setCanvasLetterSpacing({ ctx, letterSpacingPx: layout.letterSpacing });
}

function applyMatrix(ctx: TextCanvasContext, matrix: Matrix) {
	if (matrix !== IDENTITY) ctx.transform(...matrix);
}

/** Runs `paint` with the piece's place, limits, opacity and blur applied. */
function withPiece({
	ctx,
	piece,
	layout,
	paint,
	opacity = piece.opacity,
}: {
	ctx: TextCanvasContext;
	piece: DrawPiece;
	layout: MeasuredTextLayout;
	paint: () => void;
	opacity?: number;
}) {
	if (opacity <= 0.002) return;
	const plain = piece.matrix === IDENTITY && !piece.clip && !piece.reveal && piece.blur < 0.3 && opacity === 1;
	if (plain) {
		paint();
		return;
	}
	ctx.save();
	if (opacity < 1) ctx.globalAlpha *= opacity;
	if (piece.clip || piece.reveal) {
		// Tall enough for accents and tails, and for a line height tighter than the font.
		const half = Math.max(layout.lineHeightPx, layout.scaledFontSize * 1.18) / 2;
		const left = piece.reveal?.left ?? -1e5;
		const right = piece.reveal?.right ?? 1e5;
		ctx.beginPath();
		ctx.rect(left, piece.y - half, right - left, half * 2);
		ctx.clip();
	}
	applyMatrix(ctx, piece.matrix);
	if (piece.blur >= 0.3) ctx.filter = `blur(${piece.blur.toFixed(2)}px)`;
	paint();
	ctx.restore();
}

function letters({ ctx, piece, how, dx = 0 }: { ctx: TextCanvasContext; piece: DrawPiece; how: "fillText" | "strokeText"; dx?: number }) {
	if (piece.replace) {
		const width = ctx.measureText(piece.replace).width;
		const fit = Math.max(0.4, Math.min(1, (piece.width * 1.06) / Math.max(1, width)));
		ctx.save();
		ctx.translate(piece.x + piece.width / 2 + dx, piece.y);
		ctx.scale(fit, 1);
		ctx[how](piece.replace, -width / 2, 0);
		ctx.restore();
		return;
	}
	ctx[how](piece.text, piece.x + dx, piece.y);
}

function lineRight({ layout, line }: { layout: MeasuredTextLayout; line: number }) {
	const { width } = layout.lineMetrics[line];
	return layout.textAlign === "left" ? width : layout.textAlign === "right" ? 0 : width / 2;
}

function decoration({ ctx, piece, layout }: { ctx: TextCanvasContext; piece: DrawPiece; layout: MeasuredTextLayout }) {
	if (layout.textDecoration === "none") return;
	const bar = getTextDecorationBar({
		textDecoration: layout.textDecoration,
		lineY: piece.y,
		metrics: layout.lineMetrics[piece.line],
		scaledFontSize: layout.scaledFontSize,
	});
	if (!bar) return;
	// A pixel of overlap hides the seam between two letters' underlines.
	const last = piece.x + piece.width >= lineRight({ layout, line: piece.line }) - 0.5;
	ctx.fillRect(piece.x, bar.y, piece.width + (last ? 0 : 1), bar.thickness);
}

function fillPaint({ ctx, layout, style, textColor }: { ctx: TextCanvasContext } & Pick<TextPaint, "layout" | "style" | "textColor">): string | CanvasGradient {
	if (!style.gradient) return textColor;
	const { block } = layout;
	const width = block.maxWidth;
	// The letters fill less than the full line height; matching them keeps both end colours visible.
	const height = Math.max(1, block.height - layout.lineHeightPx + layout.scaledFontSize * 0.78);
	const left = layout.textAlign === "left" ? 0 : layout.textAlign === "right" ? -width : -width / 2;
	const x = left + width / 2;
	const y = block.originY ?? 0;
	const angle = ((style.gradient.angle - 90) * Math.PI) / 180;
	const reach = (Math.abs(Math.cos(angle)) * width + Math.abs(Math.sin(angle)) * height) / 2;
	const gradient = ctx.createLinearGradient(x - Math.cos(angle) * reach, y - Math.sin(angle) * reach, x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
	const { stops } = style.gradient;
	stops.forEach((color, index) => gradient.addColorStop(index / (stops.length - 1), withAlpha({ color, alpha: 1 })));
	return gradient;
}

function drawFill({ ctx, piece, paint, fill }: { ctx: TextCanvasContext; piece: DrawPiece; paint: TextPaint; fill: string | CanvasGradient }) {
	const { layout, style, textColor } = paint;
	const alpha = ctx.globalAlpha;
	const color = (value: string | CanvasGradient, opacity = 1) => {
		ctx.globalAlpha = alpha * opacity * style.fillOpacity;
		ctx.fillStyle = value;
		letters({ ctx, piece, how: "fillText" });
		decoration({ ctx, piece, layout });
	};
	if (piece.split > 0.2) {
		// Red and blue copies behind the text, like a misaligned print.
		ctx.globalAlpha = alpha * 0.85;
		ctx.fillStyle = "#ff2b55";
		letters({ ctx, piece, how: "fillText", dx: -piece.split });
		ctx.fillStyle = "#16e0ff";
		letters({ ctx, piece, how: "fillText", dx: piece.split });
	}
	if (piece.tint && !style.gradient) color(mixColors({ from: textColor, to: piece.tint.color, amount: piece.tint.amount }));
	else {
		color(fill);
		if (piece.tint) color(piece.tint.color, piece.tint.amount);
	}
	if (piece.fill && piece.fill.right > piece.fill.left) {
		ctx.save();
		ctx.beginPath();
		ctx.rect(piece.fill.left, piece.y - layout.lineHeightPx, piece.fill.right - piece.fill.left, layout.lineHeightPx * 2);
		ctx.clip();
		color(piece.fill.color);
		ctx.restore();
	}
	ctx.globalAlpha = alpha;
}

function strokeWidths({ style, em }: { style: TextStyle; em: number }) {
	const own = style.stroke;
	const outside = own ? (own.position === "outside" ? own.width : own.position === "center" ? own.width / 2 : 0) : 0;
	return { outside: outside * em, outer: style.outerStroke ? (outside + style.outerStroke.width) * em : 0 };
}

interface Outline {
	color: string;
	/** Pixels outside the letter. */
	reach: number;
	/** What is painted on top of this outline: the letter, or a thinner outline. */
	coveredTo: number;
}

/** The strokes outside the letters, from the back to the front. */
function outlinesOf({ style, em }: { style: TextStyle; em: number }): Outline[] {
	const { outside, outer } = strokeWidths({ style, em });
	const outlines: Outline[] = [];
	const own = style.stroke?.position === "outside" ? style.stroke : undefined;
	if (style.outerStroke && outer > 0) outlines.push({ color: style.outerStroke.color, reach: outer, coveredTo: own ? outside : 0 });
	if (own) outlines.push({ color: own.color, reach: outside, coveredTo: 0 });
	return outlines;
}

function strokeOutline({ ctx, piece, outline }: { ctx: TextCanvasContext; piece: DrawPiece; outline: Outline }) {
	ctx.strokeStyle = outline.color;
	ctx.lineWidth = outline.reach * 2;
	letters({ ctx, piece, how: "strokeText" });
}

/** Removes the part of an outline that something else is painted over. */
function cutCovered({ ctx, piece, outline, amount }: { ctx: TextCanvasContext; piece: DrawPiece; outline: Outline; amount: number }) {
	ctx.save();
	ctx.globalCompositeOperation = "destination-out";
	ctx.globalAlpha *= amount;
	ctx.fillStyle = "#000";
	ctx.strokeStyle = "#000";
	ctx.lineWidth = outline.coveredTo * 2;
	if (outline.coveredTo > 0) letters({ ctx, piece, how: "strokeText" });
	letters({ ctx, piece, how: "fillText" });
	ctx.restore();
}

/**
 * Draws one outline for every piece. Where a piece is see-through, the part of its
 * outline behind the letter is taken away so it doesn't darken the fill; that fades
 * out as the piece turns solid, so nothing changes suddenly at the end of a fade.
 */
function drawOutline({ ctx, pieces, paint, outline }: { ctx: TextCanvasContext; pieces: DrawPiece[]; paint: TextPaint; outline: Outline }) {
	const { layout } = paint;
	const em = layout.scaledFontSize;
	const pad = Math.ceil(outline.reach * 1.5 + em * 0.5);
	for (const piece of pieces) {
		const amount = Math.min(1, (1 - piece.opacity) * 8);
		if (amount < 0.01) {
			withPiece({ ctx, piece, layout, paint: () => strokeOutline({ ctx, piece, outline }) });
			continue;
		}
		const width = Math.ceil(piece.width + pad * 2);
		const height = Math.ceil(em * 1.4 + pad * 2);
		const alone = scratchContext({ slot: 1, width, height });
		setFont({ ctx: alone, layout });
		alone.save();
		alone.translate(pad - piece.x, height / 2 - piece.y);
		strokeOutline({ ctx: alone, piece, outline });
		cutCovered({ ctx: alone, piece, outline, amount });
		alone.restore();
		withPiece({
			ctx,
			piece,
			layout,
			paint: () => ctx.drawImage(alone.canvas, 0, 0, width, height, piece.x - pad, piece.y - height / 2, width, height),
		});
	}
}

/** The outlines with the letters cut out of them, for text whose fill is see-through. */
function drawHollowOutline({ ctx, pieces, paint, outline, region }: { ctx: TextCanvasContext; pieces: DrawPiece[]; paint: TextPaint; outline: Outline; region: Region }) {
	const { layout } = paint;
	onScratch({
		ctx,
		region,
		slot: 1,
		draw: (layer) => {
			setFont({ ctx: layer, layout });
			for (const piece of pieces) withPiece({ ctx: layer, piece, layout, paint: () => strokeOutline({ ctx: layer, piece, outline }) });
			for (const piece of pieces) withPiece({ ctx: layer, piece, layout, paint: () => cutCovered({ ctx: layer, piece, outline, amount: 1 }) });
		},
		place: (canvas, width, height) => ctx.drawImage(canvas, 0, 0, width, height, region.left, region.top, region.width, region.height),
	});
}

function drawInnerStroke({ ctx, piece, paint }: { ctx: TextCanvasContext; piece: DrawPiece; paint: TextPaint }) {
	const { stroke } = paint.style;
	if (!stroke || stroke.position === "outside") return;
	const em = paint.layout.scaledFontSize;
	if (stroke.position === "center") {
		ctx.strokeStyle = stroke.color;
		ctx.lineWidth = stroke.width * em;
		letters({ ctx, piece, how: "strokeText" });
		return;
	}
	// Only the half of the stroke that lands on the letter is kept.
	const pad = Math.ceil(em * 0.6);
	const width = Math.ceil(piece.width + pad * 2);
	const height = Math.ceil(em * 2.2);
	const inner = scratchContext({ slot: 2, width, height });
	setFont({ ctx: inner, layout: paint.layout });
	inner.translate(pad - piece.x, height / 2 - piece.y);
	inner.fillStyle = "#000";
	letters({ ctx: inner, piece, how: "fillText" });
	inner.globalCompositeOperation = "source-in";
	inner.strokeStyle = stroke.color;
	inner.lineWidth = stroke.width * em * 2;
	letters({ ctx: inner, piece, how: "strokeText" });
	ctx.drawImage(inner.canvas, 0, 0, width, height, piece.x - pad, piece.y - height / 2, width, height);
}

/** The text's outline as one flat shape, for the shadow and the glow. */
function drawSilhouette({ ctx, pieces, paint, color }: { ctx: TextCanvasContext; pieces: DrawPiece[]; paint: TextPaint; color: string }) {
	const { layout, style } = paint;
	const { outside, outer } = strokeWidths({ style, em: layout.scaledFontSize });
	const width = Math.max(outside, outer);
	setFont({ ctx, layout });
	ctx.fillStyle = color;
	ctx.strokeStyle = color;
	ctx.lineWidth = width * 2;
	const hollow = style.fillOpacity <= 0.01 && width > 0;
	for (const piece of pieces) {
		withPiece({
			ctx,
			piece,
			layout,
			paint: () => {
				if (width > 0) letters({ ctx, piece, how: "strokeText" });
				if (!hollow) letters({ ctx, piece, how: "fillText" });
				if (!hollow) decoration({ ctx, piece, layout });
			},
		});
	}
}

interface Region {
	left: number;
	top: number;
	width: number;
	height: number;
}

/** A soft copy of the text under it. `region` is in the text's own space. */
function drawSoftCopy({
	ctx,
	pieces,
	paint,
	region,
	color,
	blur,
	dx = 0,
	dy = 0,
	times = 1,
	opacity,
	slot,
}: {
	ctx: TextCanvasContext;
	pieces: DrawPiece[];
	paint: TextPaint;
	region: Region;
	color: string;
	blur: number;
	dx?: number;
	dy?: number;
	times?: number;
	opacity: number;
	slot: number;
}) {
	onScratch({
		ctx,
		region,
		slot,
		draw: (shape) => drawSilhouette({ ctx: shape, pieces, paint, color }),
		place: (canvas, width, height, scale) => {
			ctx.save();
			if (blur > 0.2) ctx.filter = `blur(${(blur * scale).toFixed(2)}px)`;
			for (let left = times; left > 0; left--) {
				ctx.globalAlpha = opacity * Math.min(1, left);
				ctx.drawImage(canvas, 0, 0, width, height, region.left + dx, region.top + dy, region.width, region.height);
			}
			ctx.restore();
		},
	});
}

/** Draws on a spare canvas at the size it ends up on the real one, so scaled-up text stays clean. */
function onScratch({
	ctx,
	region,
	slot,
	draw,
	place,
}: {
	ctx: TextCanvasContext;
	region: Region;
	slot: number;
	draw: (layer: OffscreenCanvasRenderingContext2D) => void;
	place: (canvas: OffscreenCanvas, width: number, height: number, scale: number) => void;
}) {
	const m = ctx.getTransform();
	const scale = Math.min(4, Math.max(0.05, Math.hypot(m.a, m.b)));
	const width = Math.ceil(region.width * scale);
	const height = Math.ceil(region.height * scale);
	if (width < 1 || height < 1 || width * height > 40_000_000) return;
	const layer = scratchContext({ slot, width, height });
	layer.save();
	layer.scale(scale, scale);
	layer.translate(-region.left, -region.top);
	draw(layer);
	layer.restore();
	place(layer.canvas, width, height, scale);
}

function drawBar({ ctx, bar }: { ctx: TextCanvasContext; bar: TextBar }) {
	if (bar.right <= bar.left || bar.opacity <= 0) return;
	ctx.save();
	ctx.globalAlpha *= bar.opacity;
	applyMatrix(ctx, bar.matrix);
	ctx.fillStyle = bar.color;
	ctx.beginPath();
	ctx.roundRect(bar.left, bar.y - bar.height / 2, bar.right - bar.left, bar.height, bar.radius);
	ctx.fill();
	ctx.restore();
}

function drawBackground({ ctx, paint }: { ctx: TextCanvasContext; paint: TextPaint }) {
	const { layout, background, backgroundColor, style, frame } = paint;
	const box = resolveBackgroundBox({ layout, background, backgroundColor });
	if (!box || !background || !backgroundColor) return;
	const state = frame?.background;
	if (state && state.opacity <= 0.002) return;
	ctx.save();
	if (state) {
		ctx.globalAlpha *= state.opacity;
		applyMatrix(ctx, state.matrix);
	}
	ctx.fillStyle = backgroundColor;
	ctx.beginPath();
	const from = state?.from ?? 0;
	const to = state?.to ?? 1;
	if (style.backgroundMode === "line") {
		const padX = background.paddingX * layout.fontSizeRatio;
		const padY = background.paddingY * layout.fontSizeRatio;
		layout.lines.forEach((line, index) => {
			const { width } = layout.lineMetrics[index];
			if (!line.trim()) return;
			const left = (layout.textAlign === "left" ? 0 : layout.textAlign === "right" ? -width : -width / 2) - padX + background.offsetX;
			const height = layout.lineHeightPx + padY * 2;
			const full = width + padX * 2;
			ctx.roundRect(
				left + full * from,
				getLineY({ layout, index }) - height / 2 + background.offsetY,
				Math.max(0, full * (to - from)),
				height,
				(Math.min(full, height) / 2) * (Math.min(100, Math.max(0, background.cornerRadius)) / 100),
			);
		});
	} else {
		ctx.roundRect(box.left + box.width * from, box.top, Math.max(0, box.width * (to - from)), box.height, box.radius);
	}
	ctx.fill();
	ctx.restore();
}

/** Where anything can be painted, in the text's own space. */
export function paintedRegion({ layout, style, frame, background, backgroundColor }: TextPaint): Region {
	const em = layout.scaledFontSize;
	const pad = Math.ceil(styleReach(style) * em + em * 0.45);
	const { block } = layout;
	const x = layout.textAlign === "left" ? 0 : layout.textAlign === "right" ? -block.maxWidth : -block.maxWidth / 2;
	const y = -block.height / 2 + (block.originY ?? 0);
	const box = { left: x, top: y, right: x + block.maxWidth, bottom: y + block.height };
	const include = (left: number, top: number, right: number, bottom: number) => {
		box.left = Math.min(box.left, left);
		box.top = Math.min(box.top, top);
		box.right = Math.max(box.right, right);
		box.bottom = Math.max(box.bottom, bottom);
	};
	if (frame) {
		const half = Math.max(layout.lineHeightPx, em * 1.2) / 2;
		for (const { x: left, y: middle, width, matrix, opacity, blur } of frame.pieces) {
			if (matrix === IDENTITY || opacity <= 0.002) continue;
			const [a, b, c, d, e, f] = matrix;
			const cx = left + width / 2;
			const halfWidth = width / 2;
			const spreadX = Math.abs(a) * halfWidth + Math.abs(c) * half + blur * 2;
			const spreadY = Math.abs(b) * halfWidth + Math.abs(d) * half + blur * 2;
			const px = a * cx + c * middle + e;
			const py = b * cx + d * middle + f;
			include(px - spreadX, py - spreadY, px + spreadX, py + spreadY);
		}
	}
	const back = resolveBackgroundBox({ layout, background, backgroundColor });
	if (back) {
		const extra = style.backgroundMode === "line" && background ? background.paddingY * layout.fontSizeRatio : 0;
		include(back.left - extra, back.top - extra, back.left + back.width + extra, back.top + back.height + extra);
	}
	return { left: box.left - pad, top: box.top - pad, width: box.right - box.left + pad * 2, height: box.bottom - box.top + pad * 2 };
}

/** Draws a text clip around the current origin. */
export function drawText({ ctx, ...paint }: { ctx: TextCanvasContext } & TextPaint): void {
	const { layout, style, textColor, background, backgroundColor, frame } = paint;
	if (!frame && isPlainStyle({ style, hasBackground: Boolean(background?.enabled) })) {
		drawMeasuredTextLayout({ ctx, layout, textColor, background, backgroundColor });
		return;
	}

	const em = layout.scaledFontSize;
	const pieces = (frame?.pieces ?? stillPieces(layout)).filter(
		(piece) => piece.opacity > 0.002 && !(piece.isSpace && layout.textDecoration === "none"),
	);
	drawBackground({ ctx, paint });
	for (const bar of frame?.bars ?? []) if (!bar.over) drawBar({ ctx, bar });

	if (style.shadow || style.glow) {
		const region = paintedRegion({ ...paint, background: null });
		if (style.shadow && style.shadow.opacity > 0) {
			const { color, opacity, dx, dy, blur } = style.shadow;
			drawSoftCopy({ ctx, pieces, paint, region, color, opacity, blur: blur * em, dx: dx * em, dy: dy * em, slot: 0 });
		}
		if (style.glow) {
			const { color, size, strength } = style.glow;
			drawSoftCopy({ ctx, pieces, paint, region, color, opacity: 0.75, blur: size * em, times: strength * 1.6, slot: 0 });
			drawSoftCopy({ ctx, pieces, paint, region, color, opacity: 0.9, blur: size * em * 0.3, times: strength, slot: 0 });
		}
	}

	setFont({ ctx, layout });
	const fill = fillPaint({ ctx, layout, style, textColor });
	const hollow = style.fillOpacity < 0.998;
	for (const outline of outlinesOf({ style, em })) {
		if (hollow) drawHollowOutline({ ctx, pieces, paint, outline, region: paintedRegion({ ...paint, background: null }) });
		else drawOutline({ ctx, pieces, paint, outline });
	}
	setFont({ ctx, layout });
	for (const piece of pieces) {
		withPiece({
			ctx,
			piece,
			layout,
			paint: () => {
				drawFill({ ctx, piece, paint, fill });
				drawInnerStroke({ ctx, piece, paint });
			},
		});
	}

	for (const bar of frame?.bars ?? []) if (bar.over) drawBar({ ctx, bar });
	if (frame?.caret) {
		const { x, y, height } = frame.caret;
		ctx.fillStyle = style.gradient ? style.gradient.stops[0] : textColor;
		ctx.fillRect(x, y - height / 2, Math.max(2, em * 0.07), height);
	}
}
