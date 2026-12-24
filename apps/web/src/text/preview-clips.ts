// Sample clips for the preset galleries, drawn by the same code as real ones.

import type { ParamValues } from "@/params";
import { applyTextLook, getTextLook, type TextLook } from "@/text/looks";
import type { PaintFrame } from "@/titles/components/animated-preview";
import { titleFonts } from "@/titles/insert";
import { layoutTitle } from "@/titles/layout";
import { completeTextParams, measureTitleText } from "@/titles/paint";
import { shape, text, type TitleTemplate } from "@/titles/spec";
import { clipsPainter } from "@/titles/thumbnail";
import { prepareFonts } from "./font-loading";

const CANVAS = { width: 640, height: 400 };

async function painterFor(template: TitleTemplate): Promise<PaintFrame> {
	await prepareFonts(titleFonts({ template }));
	return clipsPainter({ clips: layoutTitle({ template, canvas: CANVAS, measure: measureTitleText }), canvas: CANVAS, zoom: false });
}

const template = ({ seconds, item }: { seconds: number; item: TitleTemplate["layers"][number]["item"] }): TitleTemplate => ({
	id: "preview",
	name: "Preview",
	category: "Minimal",
	seconds,
	layers: [{ at: "center", item }],
});

export const animationPainter = ({ sample, seconds, look }: { sample: string; seconds: number; look: ParamValues }): Promise<PaintFrame> =>
	painterFor(template({ seconds, item: text({ text: sample, size: 21, font: "Inter", weight: "800", tracking: -2, leading: 1.05, look }) }));

export const motionPainter = ({ seconds, look }: { seconds: number; look: ParamValues }): Promise<PaintFrame> =>
	painterFor(
		template({
			seconds,
			item: shape({ shape: "rounded-rectangle", width: 72, height: 45, look: { fill: "#7dd3fc", fill2: "#6366f1", gradient: true, gradientAngle: 135, cornerRadius: 22, ...look } }),
		}),
	);

export async function lookPainter({ look, sample }: { look: TextLook; sample: string }): Promise<PaintFrame> {
	const styled = (fontSize: number) => applyTextLook({ params: { content: sample, fontSize }, look: getTextLook(look.id) ?? look, canvasHeight: CANVAS.height });
	const { fontFamily, fontWeight, fontStyle } = styled(1);
	await prepareFonts([{ family: String(fontFamily), weight: String(fontWeight), style: String(fontStyle ?? "normal") }]);
	const size = 22;
	const { width } = measureTitleText({ params: completeTextParams(styled(size)), canvas: CANVAS });
	const params = styled(size * Math.min(1, (CANVAS.width * 0.8) / Math.max(1, width)));
	return clipsPainter({ clips: [{ type: "text", name: sample, start: 0, duration: 10, params }], canvas: CANVAS, zoom: false });
}
