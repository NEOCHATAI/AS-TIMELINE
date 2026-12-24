import type { FrameRate } from "opencut-wasm";
import { frameTap } from "./frame-tap";
import type { AnyBaseNode } from "./nodes/base-node";
import { createCanvasSurface } from "./canvas-utils";
import { buildFrameDescriptor } from "./compositor/frame-descriptor";
import { inTurn } from "./compositor/in-turn";
import { drawNestedClips } from "./nested/nested-picture";
import { wasmCompositor } from "./compositor/wasm-compositor";
import { resolveRenderTree } from "./resolve";
import {
	measureSpanAsync,
	measureSpanSync,
	onRenderPerfFrameComplete,
} from "@/diagnostics/render-perf";

export type CanvasRendererParams = {
	width: number;
	height: number;
	fps: FrameRate;
};

export class CanvasRenderer {
	canvas: OffscreenCanvas;
	context: OffscreenCanvasRenderingContext2D;
	width: number;
	height: number;
	fps: FrameRate;

	constructor({ width, height, fps }: CanvasRendererParams) {
		this.width = width;
		this.height = height;
		this.fps = fps;

		const surface = createCanvasSurface({ width, height });
		this.canvas = surface.canvas;
		this.context = surface.context;
	}

	getOutputCanvas(): HTMLCanvasElement {
		wasmCompositor.ensureInitialized({
			width: this.width,
			height: this.height,
		});
		return wasmCompositor.getCanvas();
	}

	setSize({ width, height }: { width: number; height: number }) {
		this.width = width;
		this.height = height;

		const surface = createCanvasSurface({ width, height });
		this.canvas = surface.canvas;
		this.context = surface.context;
	}

	/** `present` gets the canvas while the picture is on it. */
	async render({ node, time, present }: { node: AnyBaseNode; time: number; present?: (canvas: HTMLCanvasElement) => void }) {
		await measureSpanAsync({
			name: "resolve",
			fn: () => resolveRenderTree({ node, renderer: this, time }),
		});
		await inTurn(() => this.draw({ node, present }));
	}

	private async draw({ node, present }: { node: AnyBaseNode; present?: (canvas: HTMLCanvasElement) => void }) {
		await drawNestedClips({ node, renderer: this });
		const { frame, textures } = await measureSpanAsync({
			name: "buildFrame",
			fn: () => buildFrameDescriptor({ node, renderer: this }),
		});
		wasmCompositor.ensureInitialized({
			width: this.width,
			height: this.height,
		});
		measureSpanSync({
			name: "syncTextures",
			fn: () => wasmCompositor.syncTextures(textures),
		});
		measureSpanSync({
			name: "renderFrame",
			fn: () => wasmCompositor.render(frame),
		});
		// The picture can only be read back while it is fresh, so listeners copy it now.
		if (frameTap.isActive()) frameTap.emit(wasmCompositor.getCanvas());
		present?.(wasmCompositor.getCanvas());
	}

	async renderToCanvas({
		node,
		time,
		targetCanvas,
	}: {
		node: AnyBaseNode;
		time: number;
		targetCanvas: HTMLCanvasElement;
	}) {
		const ctx = targetCanvas.getContext("2d");
		if (!ctx) {
			throw new Error("Failed to get target canvas context");
		}

		await this.render({
			node,
			time,
			present: (canvas) =>
				measureSpanSync({
					name: "drawImage",
					fn: () => ctx.drawImage(canvas, 0, 0, targetCanvas.width, targetCanvas.height),
				}),
		});
		onRenderPerfFrameComplete();
	}
}
