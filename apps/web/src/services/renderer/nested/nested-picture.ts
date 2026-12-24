// The picture of a clip that has a timeline inside: that timeline, drawn at the
// moment the clip is at, with nothing where it shows nothing.

import type { CanvasRenderer } from "../canvas-renderer";
import { buildFrameDescriptor } from "../compositor/frame-descriptor";
import type { FrameDescriptor } from "../compositor/types";
import { wasmCompositor } from "../compositor/wasm-compositor";
import type { AnyBaseNode } from "../nodes/base-node";
import { BlurBackgroundNode } from "../nodes/blur-background-node";
import { VideoNode } from "../nodes/video-node";
import { pictureKit } from "../picture/shared-kit";

const KEEP_PASSES = 40;

// The engine's canvas has no see-through parts. Drawn over black and over white,
// a picture differs exactly where something behind it would show.
const LIFT = `
uniform sampler2D u_black;
uniform sampler2D u_white;

void main() {
	vec3 black = texture(u_black, v_uv).rgb;
	vec3 gap = texture(u_white, v_uv).rgb - black;
	float alpha = clamp(1.0 - (gap.r + gap.g + gap.b) / 3.0, 0.0, 1.0);
	colour = vec4(min(black, alpha), alpha);
}`;

const canvases = new Map<string, { canvas: OffscreenCanvas; pass: number }>();
let versions = 0;

/** Where the picture of a clip will be. It is drawn along with the frame it is part of. */
export function nestedCanvas({
	owner,
	pass,
	width,
	height,
}: {
	owner: string;
	pass: number;
	width: number;
	height: number;
}): OffscreenCanvas {
	const kept = canvases.get(owner) ?? { canvas: new OffscreenCanvas(width, height), pass };
	kept.pass = pass;
	canvases.set(owner, kept);
	for (const [other, { pass: last }] of canvases) if (pass - last > KEEP_PASSES) canvases.delete(other);
	const { canvas } = kept;
	if (canvas.width !== width) canvas.width = width;
	if (canvas.height !== height) canvas.height = height;
	return canvas;
}

/**
 * Draws the timelines inside the clips of a resolved tree, innermost first. This
 * uses the canvas people look at, so the frame itself has to follow in one go:
 * nothing here waits for anything.
 */
export async function drawNestedClips({ node, renderer }: { node: AnyBaseNode; renderer: CanvasRenderer }): Promise<void> {
	for (const child of node.children) {
		if (child instanceof VideoNode && child.params.nested && child.resolved) {
			const sourceVersion = await drawInto({ clip: child.params, nested: child.params.nested, canvas: child.resolved.source, renderer });
			child.resolved = { ...child.resolved, sourceVersion };
		} else if (child instanceof BlurBackgroundNode && child.params.nested && child.resolved) {
			const { backdropSource } = child.resolved;
			const version = await drawInto({ clip: child.params, nested: child.params.nested, canvas: backdropSource.source, renderer });
			child.resolved = { ...child.resolved, backdropSource: { ...backdropSource, version } };
		}
	}
}

async function drawInto({
	clip: { owner, isPreview },
	nested,
	canvas,
	renderer,
}: {
	clip: { owner: string; isPreview?: boolean };
	nested: AnyBaseNode;
	canvas: CanvasImageSource;
	renderer: CanvasRenderer;
}): Promise<number> {
	await drawNestedClips({ node: nested, renderer });
	const { width, height } = renderer;
	const { frame, textures, isCovered } = await buildFrameDescriptor({
		node: nested,
		renderer,
		path: `${isPreview ? "preview" : "export"}:${owner}`,
	});
	wasmCompositor.ensureInitialized({ width, height });
	wasmCompositor.syncTextures(textures, { isPart: true });
	const context = canvas instanceof OffscreenCanvas ? canvas.getContext("2d") : null;
	if (context) {
		context.globalCompositeOperation = "copy";
		context.drawImage(isCovered ? drawOver({ frame, shade: 0 }) : lifted({ frame, width, height }), 0, 0);
	}
	return ++versions;
}

function drawOver({ frame, shade }: { frame: FrameDescriptor; shade: 0 | 1 }): HTMLCanvasElement {
	wasmCompositor.render({ ...frame, clear: { color: [shade, shade, shade, 1] } });
	return wasmCompositor.getCanvas();
}

function lifted({ frame, width, height }: { frame: FrameDescriptor; width: number; height: number }): HTMLCanvasElement | OffscreenCanvas {
	if (!pictureKit.start()) return drawOver({ frame, shade: 0 });
	const upload = (shade: 0 | 1) => pictureKit.upload({ key: `nested:${shade}`, source: drawOver({ frame, shade }), version: {} });
	pictureKit.resize({ width, height });
	const isDrawn = pictureKit.draw({ shader: LIFT, to: null, textures: { u_black: upload(0), u_white: upload(1) } });
	return isDrawn ? pictureKit.canvas : drawOver({ frame, shade: 0 });
}
