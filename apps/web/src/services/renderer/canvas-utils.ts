export function createCanvasSurface({
	width,
	height,
}: {
	width: number;
	height: number;
}): {
	canvas: OffscreenCanvas;
	context: OffscreenCanvasRenderingContext2D;
} {
	const canvas = new OffscreenCanvas(width, height);
	const context = canvas.getContext("2d");
	if (!context) {
		throw new Error("Failed to create 2D rendering context");
	}
	return { canvas, context };
}

const kept = new Map<string, OffscreenCanvasRenderingContext2D>();

/** An empty canvas for a step in between. It is only good until the same name is asked for again. */
export function scratch({ name, width, height }: { name: string; width: number; height: number }): OffscreenCanvasRenderingContext2D {
	const known = kept.get(name);
	if (known && known.canvas.width === width && known.canvas.height === height) {
		known.reset();
		return known;
	}
	const { context } = createCanvasSurface({ width, height });
	kept.set(name, context);
	return context;
}
