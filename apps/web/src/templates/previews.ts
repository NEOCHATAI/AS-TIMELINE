import { lateFontCount } from "@/text/font-loading";
import type { PaintFrame } from "@/titles/components/animated-preview";
import type { CanvasSize } from "@/titles/types";
import { layoutTitles, planFor } from "./apply";
import { planPainter, sampleMedia } from "./sketch";

/** Thumbnails repeat the beginning: enough to see what a template does. */
export const PREVIEW_SECONDS = 12;
/** By then the first title has arrived everywhere. */
export const PREVIEW_POSTER = 1.6;

const painters = new Map<string, Promise<PaintFrame>>();
let paintersAreFor = "";

/** The same painter for as long as the canvas keeps its shape and no font arrives late. */
export function templatePainter({ templateId, slots, canvas }: { templateId: string; slots: number; canvas: CanvasSize }): Promise<PaintFrame> {
	const situation = `${canvas.width}x${canvas.height}|${lateFontCount()}`;
	if (situation !== paintersAreFor) {
		painters.clear();
		paintersAreFor = situation;
	}
	const known = painters.get(templateId);
	if (known) return known;
	const prepare = async () => {
		const plan = planFor({ templateId, media: sampleMedia({ count: Math.max(1, Math.min(slots, 24)) }), canvas, beats: [] });
		// Only what the thumbnail gets to see.
		const titles = plan.titles.filter(({ start }) => start < PREVIEW_SECONDS);
		return planPainter({ plan, titleClips: await layoutTitles({ titles, canvas }), canvas });
	};
	const painter = prepare();
	painters.set(templateId, painter);
	return painter;
}
