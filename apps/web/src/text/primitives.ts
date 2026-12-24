import type { TextCanvasContext, TextBlockMeasurement } from "@/text/layout";
import { DEFAULTS } from "@/timeline/defaults";
import { clamp } from "@/utils/math";
import { CORNER_RADIUS_MAX, CORNER_RADIUS_MIN } from "./background";
import {
	drawTextDecoration,
	getTextBackgroundRect,
	measureTextBlock,
	setCanvasLetterSpacing,
} from "./layout";
import { fallbackFamilies } from "./font-loading";
import { FONT_SIZE_SCALE_REFERENCE } from "./typography";
import { wrapText } from "./wrap";

export type TextAlign = "left" | "center" | "right";
export type TextFontWeight =
	| "100"
	| "200"
	| "300"
	| "normal"
	| "500"
	| "600"
	| "bold"
	| "800"
	| "900";
export type TextFontStyle = "normal" | "italic";
export type TextDecoration = "none" | "underline" | "line-through";

export interface TextLayoutParams {
	content: string;
	fontSize: number;
	fontFamily: string;
	fontWeight: TextFontWeight;
	fontStyle: TextFontStyle;
	textAlign: TextAlign;
	textDecoration?: TextDecoration;
	letterSpacing?: number;
	lineHeight?: number;
	allCaps?: boolean;
	/** Pixels to wrap at; 0 keeps only the text's own line breaks. */
	boxWidth?: number;
	verticalAlign?: "top" | "middle" | "bottom";
}

export interface ResolvedTextLayout {
	scaledFontSize: number;
	fontString: string;
	letterSpacing: number;
	lineHeightPx: number;
	fontSizeRatio: number;
	textAlign: TextAlign;
	textDecoration: TextDecoration;
}

export interface MeasuredTextLayout extends ResolvedTextLayout {
	lines: string[];
	lineMetrics: TextMetrics[];
	block: TextBlockMeasurement;
}

export interface ResolvedTextBackgroundLike {
	enabled: boolean;
	color: string;
	paddingX: number;
	paddingY: number;
	offsetX: number;
	offsetY: number;
	cornerRadius: number;
}

export function quoteFontFamily({ fontFamily }: { fontFamily: string }): string {
	return `"${fontFamily.replace(/"/g, '\\"')}"`;
}

export function buildTextFontString({
	fontFamily,
	fontWeight,
	fontStyle,
	scaledFontSize,
}: {
	fontFamily: string;
	fontWeight: TextFontWeight;
	fontStyle: TextFontStyle;
	scaledFontSize: number;
}): string {
	const families = [fontFamily, ...fallbackFamilies({ fontFamily })]
		.map((family) => quoteFontFamily({ fontFamily: family }))
		.join(", ");
	return `${fontStyle} ${fontWeight} ${scaledFontSize}px ${families}, sans-serif`;
}

export function resolveTextLayout({
	text,
	canvasHeight,
}: {
	text: TextLayoutParams;
	canvasHeight: number;
}): ResolvedTextLayout {
	const scaledFontSize =
		text.fontSize * (canvasHeight / FONT_SIZE_SCALE_REFERENCE);
	const fontStyle = text.fontStyle === "italic" ? "italic" : "normal";
	const letterSpacing = text.letterSpacing ?? DEFAULTS.text.letterSpacing;
	const lineHeightPx =
		scaledFontSize * (text.lineHeight ?? DEFAULTS.text.lineHeight);
	const fontSizeRatio = text.fontSize / 15;

	return {
		scaledFontSize,
		fontString: buildTextFontString({
			fontFamily: text.fontFamily,
			fontWeight: text.fontWeight,
			fontStyle,
			scaledFontSize,
		}),
		letterSpacing,
		lineHeightPx,
		fontSizeRatio,
		textAlign: text.textAlign,
		textDecoration: text.textDecoration ?? "none",
	};
}

export function measureTextLayout({
	text,
	canvasHeight,
	ctx,
}: {
	text: TextLayoutParams;
	canvasHeight: number;
	ctx: TextCanvasContext;
}): MeasuredTextLayout {
	const resolvedLayout = resolveTextLayout({ text, canvasHeight });
	const content = text.allCaps
		? text.content.toLocaleUpperCase()
		: text.content;

	ctx.save();
	ctx.font = resolvedLayout.fontString;
	ctx.textBaseline = "middle";
	setCanvasLetterSpacing({
		ctx,
		letterSpacingPx: resolvedLayout.letterSpacing,
	});
	const lines =
		text.boxWidth && text.boxWidth > 0
			? wrapText({
					text: content,
					maxWidth: text.boxWidth,
					measure: (line) => ctx.measureText(line).width,
				})
			: content.split("\n");
	const lineMetrics = lines.map((line) => ctx.measureText(line));
	ctx.restore();

	const block = measureTextBlock({
		lineMetrics,
		lineHeightPx: resolvedLayout.lineHeightPx,
		verticalAlign: text.verticalAlign,
	});

	return {
		...resolvedLayout,
		lines,
		lineMetrics,
		block,
	};
}

/** Middle of a line, from the text's anchor. */
export function getLineY({
	layout,
	index,
}: {
	layout: MeasuredTextLayout;
	index: number;
}): number {
	return (
		index * layout.lineHeightPx -
		layout.block.visualCenterOffset +
		(layout.block.originY ?? 0)
	);
}

/** The box behind the text, or null when it has none. */
export function resolveBackgroundBox({
	layout,
	background,
	backgroundColor,
}: {
	layout: MeasuredTextLayout;
	background?: ResolvedTextBackgroundLike | null;
	backgroundColor?: string;
}): {
	left: number;
	top: number;
	width: number;
	height: number;
	radius: number;
} | null {
	if (
		!background?.enabled ||
		!backgroundColor ||
		backgroundColor === "transparent" ||
		layout.lines.length === 0
	) {
		return null;
	}
	const rect = getTextBackgroundRect({
		textAlign: layout.textAlign,
		block: layout.block,
		background: {
			...background,
			color: backgroundColor,
		},
		fontSizeRatio: layout.fontSizeRatio,
	});
	if (!rect) return null;
	const p =
		clamp({
			value: background.cornerRadius,
			min: CORNER_RADIUS_MIN,
			max: CORNER_RADIUS_MAX,
		}) / 100;
	return { ...rect, radius: (Math.min(rect.width, rect.height) / 2) * p };
}

export function drawMeasuredTextLayout({
	ctx,
	layout,
	textColor,
	background,
	backgroundColor,
	textBaseline = "middle",
}: {
	ctx: TextCanvasContext;
	layout: MeasuredTextLayout;
	textColor: string;
	background?: ResolvedTextBackgroundLike | null;
	backgroundColor?: string;
	textBaseline?: CanvasTextBaseline;
}): void {
	ctx.font = layout.fontString;
	ctx.textAlign = layout.textAlign;
	ctx.textBaseline = textBaseline;
	ctx.fillStyle = textColor;
	setCanvasLetterSpacing({ ctx, letterSpacingPx: layout.letterSpacing });

	const box = resolveBackgroundBox({ layout, background, backgroundColor });
	if (box && backgroundColor) {
		ctx.fillStyle = backgroundColor;
		ctx.beginPath();
		ctx.roundRect(box.left, box.top, box.width, box.height, box.radius);
		ctx.fill();
		ctx.fillStyle = textColor;
	}

	for (let index = 0; index < layout.lines.length; index++) {
		const lineY = getLineY({ layout, index });
		ctx.fillText(layout.lines[index], 0, lineY);
		drawTextDecoration({
			ctx,
			textDecoration: layout.textDecoration,
			lineWidth: layout.lineMetrics[index].width,
			lineY,
			metrics: layout.lineMetrics[index],
			scaledFontSize: layout.scaledFontSize,
			textAlign: layout.textAlign,
		});
	}
}

export function strokeMeasuredTextLayout({
	ctx,
	layout,
	strokeColor,
	strokeWidth,
	textBaseline = "middle",
}: {
	ctx: TextCanvasContext;
	layout: MeasuredTextLayout;
	strokeColor: string;
	strokeWidth: number;
	textBaseline?: CanvasTextBaseline;
}): void {
	ctx.font = layout.fontString;
	ctx.textAlign = layout.textAlign;
	ctx.textBaseline = textBaseline;
	ctx.strokeStyle = strokeColor;
	ctx.lineWidth = strokeWidth;
	ctx.lineJoin = "round";
	ctx.lineCap = "round";
	setCanvasLetterSpacing({ ctx, letterSpacingPx: layout.letterSpacing });

	for (let index = 0; index < layout.lines.length; index++) {
		const lineY = getLineY({ layout, index });
		ctx.strokeText(layout.lines[index], 0, lineY);
	}
}
