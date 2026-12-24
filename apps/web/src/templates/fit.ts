import type { ParamValues } from "@/params";
import type { CanvasShape, CanvasSize, Cell, Frame, FrameMask, TemplateMedia } from "./types";

export const WHOLE: Cell = { x: 0.5, y: 0.5, width: 1, height: 1 };

export function shapeOf({ width, height }: CanvasSize): CanvasShape {
	const ratio = width / height;
	return ratio > 1.15 ? "wide" : ratio < 0.87 ? "tall" : "square";
}

const round = (value: number, digits = 4) => Math.round(value * 10 ** digits) / 10 ** digits;

/** A hair of overlap, so rounding never leaves a line of background at an edge. */
const BLEED = 1.002;

/**
 * Size, place and cut of a picture so it fills (or fits inside) a part of the
 * canvas. Clips are drawn as large as fits the canvas; scale 1 is that size.
 */
export function placeInCell({
	media,
	canvas,
	frame,
}: {
	media: Pick<TemplateMedia, "width" | "height">;
	canvas: CanvasSize;
	frame: Pick<Frame, "cell" | "fit" | "rotate" | "border" | "mask">;
}): { params: ParamValues; mask?: FrameMask } {
	const { cell = WHOLE, fit = "cover", rotate = 0, border, mask } = frame;
	const width = media.width || canvas.width;
	const height = media.height || canvas.height;
	const contain = Math.min(canvas.width / width, canvas.height / height);
	const shown = { width: width * contain, height: height * contain };
	const wanted = { width: cell.width * canvas.width, height: cell.height * canvas.height };
	const scales = [wanted.width / shown.width, wanted.height / shown.height];
	const scale = fit === "cover" ? Math.max(...scales) * BLEED : Math.min(...scales);

	const params: ParamValues = {
		"transform.positionX": round((cell.x - 0.5) * canvas.width, 2),
		"transform.positionY": round((cell.y - 0.5) * canvas.height, 2),
		"transform.scaleX": round(scale),
		"transform.scaleY": round(scale),
		"transform.rotate": rotate,
	};

	const isWhole = cell.x === 0.5 && cell.y === 0.5 && cell.width >= 1 && cell.height >= 1;
	// Masks are measured in the picture, which is larger than its cell where it is cut off.
	const part = fit === "cover" ? { width: Math.min(1, wanted.width / (shown.width * scale)), height: Math.min(1, wanted.height / (shown.height * scale)) } : { width: 1, height: 1 };
	if (mask) {
		const number = (key: string, fallback: number) => (typeof mask.params[key] === "number" ? mask.params[key] : fallback);
		return {
			params,
			mask: {
				type: mask.type,
				params: {
					...mask.params,
					centerX: round(number("centerX", 0) * part.width),
					centerY: round(number("centerY", 0) * part.height),
					width: round(number("width", 1) * part.width),
					height: round(number("height", 1) * part.height),
				},
			},
		};
	}
	if (!border && (isWhole || (part.width > 0.995 && part.height > 0.995))) return { params };
	return {
		params,
		mask: {
			type: "rectangle",
			params: {
				width: round(part.width),
				height: round(part.height),
				...(border ? { strokeColor: border.color, strokeWidth: round((border.size / 100) * Math.min(canvas.width, canvas.height), 1), strokeAlign: "inside" } : {}),
			},
		},
	};
}
