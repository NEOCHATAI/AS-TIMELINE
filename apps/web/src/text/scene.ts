// Everything needed to draw one text clip at one moment.

import type { ElementAnimations } from "@/animation/types";
import type { ParamValues } from "@/params";
import { restingBounds, buildPieces, type TextGeometry, type TextLineGeometry } from "./animation/geometry";
import { needsPieces, resolveTextFrame, type TextFrame } from "./animation/resolve";
import { checkFont, CHECK_FONT_SIZE, fitPieces } from "./cluster-fit";
import { placeClusters } from "./clusters";
import { setCanvasLetterSpacing, type TextCanvasContext } from "./layout";
import { getLineY, type MeasuredTextLayout } from "./primitives";
import { readParams, readTextStyle, type TextStyle } from "./style";

export interface TextScene {
	style: TextStyle;
	/** Null when every letter is in its place and the still picture is right. */
	frame: TextFrame | null;
}

const measuredLines = new Map<string, TextLineGeometry["clusters"]>();

function lineClusters({ ctx, layout, index }: { ctx: TextCanvasContext; layout: MeasuredTextLayout; index: number }): TextLineGeometry["clusters"] {
	const line = layout.lines[index];
	const { fontString, letterSpacing, scaledFontSize } = layout;
	const key = `${fontString}|${letterSpacing}|${layout.lineMetrics[index].width}|${line}`;
	const known = measuredLines.get(key);
	if (known) return known;

	const pieces = fitPieces({
		line,
		font: checkFont({ fontString, scaledFontSize }),
		spacing: letterSpacing * (CHECK_FONT_SIZE / scaledFontSize),
	});
	ctx.save();
	ctx.font = fontString;
	ctx.textBaseline = "middle";
	setCanvasLetterSpacing({ ctx, letterSpacingPx: letterSpacing });
	const clusters = placeClusters({ pieces, measure: (text) => ctx.measureText(text).width });
	ctx.restore();
	if (measuredLines.size > 400) measuredLines.clear();
	measuredLines.set(key, clusters);
	return clusters;
}

export function buildTextGeometry({ ctx, layout, curve }: { ctx: TextCanvasContext; layout: MeasuredTextLayout; curve: number }): TextGeometry {
	const { block, textAlign } = layout;
	const startOf = (width: number) => (textAlign === "left" ? 0 : textAlign === "right" ? -width : -width / 2);
	return {
		lines: layout.lines.map((_, index) => {
			const { width } = layout.lineMetrics[index];
			return { clusters: lineClusters({ ctx, layout, index }), left: startOf(width), width, y: getLineY({ layout, index }) };
		}),
		em: layout.scaledFontSize,
		lineHeight: layout.lineHeightPx,
		block: {
			left: startOf(block.maxWidth),
			top: -block.height / 2 + (block.originY ?? 0),
			width: block.maxWidth,
			height: block.height,
		},
		align: textAlign,
		curve,
	};
}

export function resolveTextScene({
	ctx,
	layout,
	params,
	animations,
	localTime,
	duration,
	trimStart = 0,
}: {
	ctx: TextCanvasContext;
	layout: MeasuredTextLayout;
	params: ParamValues;
	animations?: ElementAnimations;
	/** Ticks since the clip started. */
	localTime: number;
	duration: number;
	trimStart?: number;
}): TextScene {
	const read = readParams({ params, animations, localTime });
	const style = readTextStyle(read);
	const curve = read.number("curve", 0);
	if (!needsPieces({ params: { ...params, curve } })) return { style, frame: null };
	return {
		style,
		frame: resolveTextFrame({
			params,
			localTime,
			duration,
			sourceTime: localTime + trimStart,
			geometry: buildTextGeometry({ ctx, layout, curve }),
		}),
	};
}

/** The box around bent text, which no longer fits the straight one. */
export function curvedRect({ ctx, layout, curve }: { ctx: TextCanvasContext; layout: MeasuredTextLayout; curve: number }) {
	const geometry = buildTextGeometry({ ctx, layout, curve });
	const { left, top, right, bottom } = restingBounds({ pieces: buildPieces({ geometry, unit: "char" }).pieces, geometry });
	return { left, top, width: right - left, height: bottom - top };
}
