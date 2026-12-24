// Checks that a line drawn piece by piece looks the same as the line drawn whole
// in the actual font, and joins the pieces that don't (ligatures, swashes).

import { joinPieces, placeClusters, splitLine } from "./clusters";
import { setCanvasLetterSpacing } from "./layout";

const CHECK_SIZE = 48;
const MAX_CHECK_WIDTH = 4096;
const PAD = 24;
/** Colour difference (0-255) that counts as a different picture. */
const VISIBLE = 20;

let surfaces: [OffscreenCanvasRenderingContext2D, OffscreenCanvasRenderingContext2D] | null = null;

function checkSurfaces() {
	if (surfaces) return surfaces;
	const make = () => {
		const context = new OffscreenCanvas(MAX_CHECK_WIDTH, CHECK_SIZE * 3).getContext("2d", { willReadFrequently: true });
		if (!context) throw new Error("Failed to create a text check canvas");
		return context;
	};
	surfaces = [make(), make()];
	return surfaces;
}

function prepare({ ctx, font, spacing, width }: { ctx: OffscreenCanvasRenderingContext2D; font: string; spacing: number; width: number }) {
	ctx.clearRect(0, 0, width, CHECK_SIZE * 3);
	ctx.font = font;
	ctx.textAlign = "left";
	ctx.textBaseline = "middle";
	ctx.fillStyle = "#fff";
	setCanvasLetterSpacing({ ctx, letterSpacingPx: spacing });
}

/** Columns (from the line's start) where the two drawings differ. */
function differingColumns({ width }: { width: number }): number[] {
	const [whole, parts] = checkSurfaces();
	const height = CHECK_SIZE * 3;
	const a = whole.getImageData(0, 0, width, height).data;
	const b = parts.getImageData(0, 0, width, height).data;
	const columns: number[] = [];
	for (let x = 0; x < width; x++) {
		let differs = 0;
		for (let y = 0; y < height; y++) {
			const at = (y * width + x) * 4 + 3;
			if (Math.abs(a[at] - b[at]) > VISIBLE) differs++;
		}
		if (differs > 0) columns.push(x - PAD);
	}
	return columns;
}

const fitted = new Map<string, string[]>();

/**
 * The movable pieces of a line for a font. `font` must be a font string at
 * CHECK_SIZE pixels, and `spacing` the letter spacing at that size.
 */
export function fitPieces({ line, font, spacing }: { line: string; font: string; spacing: number }): string[] {
	const [whole, parts] = checkSurfaces();
	prepare({ ctx: whole, font, spacing, width: 1 });
	const lineWidth = whole.measureText(line).width;
	// The width is part of the key so a font that finishes loading is checked again.
	const key = `${font}|${spacing}|${lineWidth}|${line}`;
	const known = fitted.get(key);
	if (known) return known;

	let pieces = splitLine(line);
	const width = Math.ceil(lineWidth) + PAD * 2;
	if (pieces.length > 1 && width <= MAX_CHECK_WIDTH) {
		const measure = (text: string) => whole.measureText(text).width;
		const middle = CHECK_SIZE * 1.5;
		prepare({ ctx: whole, font, spacing, width });
		whole.fillText(line, PAD, middle);
		for (let round = 0; round < 4 && pieces.length > 1; round++) {
			const clusters = placeClusters({ pieces, measure });
			prepare({ ctx: parts, font, spacing, width });
			for (const { text, x } of clusters) parts.fillText(text, PAD + x, middle);
			const columns = differingColumns({ width });
			if (columns.length === 0) break;
			pieces = joinAt({ pieces, edges: clusters.map(({ x, width: size }) => [x, x + size]), columns });
		}
	}
	if (fitted.size > 600) fitted.clear();
	fitted.set(key, pieces);
	return pieces;
}

/** Joins every pair of neighbours whose shared area looks different. */
function joinAt({ pieces, edges, columns }: { pieces: string[]; edges: number[][]; columns: number[] }): string[] {
	const joined = new Set<number>();
	for (const column of columns) {
		const at = edges.findIndex(([from, to]) => column >= from - 0.5 && column <= to + 0.5);
		const index = at === -1 ? (column < 0 ? 0 : edges.length - 1) : at;
		const [from, to] = edges[index];
		// Join towards the side of the letter the difference is on.
		const other = column < (from + to) / 2 ? index - 1 : index + 1;
		const first = Math.min(index, other);
		if (first < 0 || first >= pieces.length - 1) continue;
		if (/^\s/.test(pieces[first]) || /^\s/.test(pieces[first + 1])) continue;
		joined.add(first);
	}
	if (joined.size === 0) return pieces;
	let result = pieces;
	for (const first of [...joined].sort((a, b) => b - a)) result = joinPieces({ pieces: result, from: first, to: first + 1 });
	return result;
}

export function checkFont({ fontString, scaledFontSize }: { fontString: string; scaledFontSize: number }): string {
	return fontString.replace(`${scaledFontSize}px`, `${CHECK_SIZE}px`);
}

export const CHECK_FONT_SIZE = CHECK_SIZE;
