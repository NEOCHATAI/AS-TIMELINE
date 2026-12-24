// Transitions that need both pictures. Each clip is drawn on its own by the
// engine, exactly as it would be on the canvas, and the shader mixes the two
// into one layer. Tracks above and below never notice.

import { getCompositorCanvas, renderFrame } from "opencut-wasm";
import type { ShaderTransition } from "@/transitions/resolve";
import type { CanvasRenderer } from "../canvas-renderer";
import type { FrameItemDescriptor, TextureUploadDescriptor } from "../compositor/types";
import { identityKey } from "../compositor/identity-key";
import { fxRenderer, type TransitionPicture } from "./fx-renderer";

type Layer = Extract<FrameItemDescriptor, { type: "layer" }>;

/** What one clip puts on the canvas. */
export interface ClipPicture {
	items: FrameItemDescriptor[];
	/** Nothing behind it can show through. Saves drawing it twice. */
	opaque: boolean;
}

export const layersOf = (picture: ClipPicture) => picture.items.filter((item): item is Layer => item.type === "layer");

/** Changes whenever the clip would look different. */
export function pictureHash(picture: ClipPicture, textures: ReadonlyMap<string, TextureUploadDescriptor>): string {
	const texture = (id: string) => {
		const found = textures.get(id);
		if (!found) return "";
		return found.kind === "rendered" ? found.contentHash : `${identityKey(found.source)}:${found.version ?? ""}`;
	};
	return layersOf(picture)
		.map((layer) => `${JSON.stringify(layer)}|${texture(layer.textureId)}|${layer.mask ? texture(layer.mask.textureId) : ""}`)
		.join("||");
}

export function composeTransition({
	renderer,
	id,
	textures,
	shader,
	seconds,
	from,
	to,
}: {
	renderer: CanvasRenderer;
	id: string;
	textures: Map<string, TextureUploadDescriptor>;
	shader: ShaderTransition;
	/** Time for shaders that move on their own. */
	seconds: number;
	from: ClipPicture | null;
	to: ClipPicture | null;
}): ClipPicture {
	// Shader broken or switched off: cut, like a project without the pack.
	if (!fxRenderer.canRun(shader.item)) return to ?? from ?? { items: [], opaque: false };

	const { width, height } = renderer;
	const picture = (clip: ClipPicture | null): TransitionPicture | null => {
		if (!clip) return null;
		// Blend modes apply to the finished transition, not to the black behind a clip.
		const items = layersOf(clip).map((layer): Layer => ({ ...layer, blendMode: "normal" }));
		const over = (value: number) => () => {
			renderFrame({ width, height, clear: { color: [value, value, value, 1] }, items });
			return getCompositorCanvas();
		};
		return { key: `${width}x${height}:${pictureHash(clip, textures)}`, black: over(0), white: clip.opaque ? null : over(1) };
	};
	const [a, b] = [picture(from), picture(to)];
	const { item, params, progress } = shader;
	textures.set(id, {
		kind: "rendered",
		id,
		contentHash: `transition:${item.type}:${JSON.stringify(params)}:${progress}:${seconds}:${a?.key ?? ""}>${b?.key ?? ""}`,
		width,
		height,
		draw: (ctx) => {
			const result = fxRenderer.transition({ item, params, progress, time: seconds, width, height, from: a, to: b });
			if (result) ctx.drawImage(result, 0, 0, width, height);
		},
	});

	const modes = [from, to].map((clip) => (clip ? layersOf(clip)[0]?.blendMode : undefined));
	const blendMode = (progress < 0.5 ? (modes[0] ?? modes[1]) : (modes[1] ?? modes[0])) ?? "normal";
	return {
		opaque: false,
		items: [
			{
				type: "layer",
				textureId: id,
				transform: { centerX: width / 2, centerY: height / 2, width, height, rotationDegrees: 0, flipX: false, flipY: false },
				opacity: 1,
				blendMode,
				effectPassGroups: [],
				mask: null,
			},
		],
	};
}
