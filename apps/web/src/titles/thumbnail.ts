import { lateFontCount } from "@/text/font-loading";
import type { PaintFrame } from "./components/animated-preview";
import { prepareTitle } from "./insert";
import { paintTitle, titleBounds } from "./paint";
import type { TitleTemplate } from "./spec";
import type { CanvasSize, TitleClip } from "./types";
import { fitViewBox } from "./view-box";

/** A painter for clips that brings them closer when they only fill a corner. */
export function clipsPainter({ clips, canvas, zoom = true }: { clips: TitleClip[]; canvas: CanvasSize; zoom?: boolean }): PaintFrame {
	const content = zoom ? titleBounds({ clips, canvas }) : null;
	return ({ ctx, width, height, seconds }) => {
		const box = fitViewBox({ content, canvas, aspect: width / height });
		const scale = width / box.width;
		ctx.setTransform(scale, 0, 0, scale, -box.x * scale, -box.y * scale);
		paintTitle({ ctx, clips, canvas, seconds });
	};
}

const painters = new Map<string, Promise<PaintFrame>>();
let paintersAreFor = "";

/** The same painter for as long as the canvas keeps its shape and no font arrives late. */
export function titlePainter({ template, canvas }: { template: TitleTemplate; canvas: CanvasSize }): Promise<PaintFrame> {
	const situation = `${canvas.width}x${canvas.height}|${lateFontCount()}`;
	if (situation !== paintersAreFor) {
		painters.clear();
		paintersAreFor = situation;
	}
	let painter = painters.get(template.id);
	if (!painter) {
		painter = prepareTitle({ template, canvas }).then((clips) => clipsPainter({ clips, canvas, zoom: !template.solid }));
		painters.set(template.id, painter);
	}
	return painter;
}
