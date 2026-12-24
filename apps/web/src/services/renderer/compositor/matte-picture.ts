// Track mattes: a clip that is only seen where another one is, or where it is
// bright. Both are drawn by the engine as they would be on the canvas, so
// whatever moves, animates or styles them counts.

import { getCompositorCanvas, renderFrame } from "opencut-wasm";
import { isByBrightness, isInverted } from "@/compositing/matte";
import type { MatteMode } from "@/compositing/types";
import type { CanvasRenderer } from "../canvas-renderer";
import { type ClipPicture, layersOf, pictureHash } from "../fx/transition-layer";
import { pictureKit } from "../picture/shared-kit";
import type { FrameItemDescriptor, TextureUploadDescriptor } from "./types";

// The engine's canvas is never see-through, so each picture is drawn over black
// and over white: they differ exactly where something behind it would show.
const CUT = `
uniform sampler2D u_black;
uniform sampler2D u_white;
uniform sampler2D u_stencilBlack;
uniform sampler2D u_stencilWhite;
uniform float u_isOpaque;
uniform float u_isByBrightness;
uniform float u_isInverted;

float alphaOf(vec3 black, vec3 white) {
	vec3 gap = white - black;
	return clamp(1.0 - (gap.r + gap.g + gap.b) / 3.0, 0.0, 1.0);
}

void main() {
	vec4 picture = vec4(texture(u_black, v_uv).rgb, 1.0);
	if (u_isOpaque < 0.5) {
		picture.a = alphaOf(picture.rgb, texture(u_white, v_uv).rgb);
		picture.rgb = min(picture.rgb, picture.a);
	}
	vec3 stencil = texture(u_stencilBlack, v_uv).rgb;
	float shown = u_isByBrightness > 0.5
		? dot(stencil, vec3(0.2126, 0.7152, 0.0722))
		: alphaOf(stencil, texture(u_stencilWhite, v_uv).rgb);
	colour = picture * mix(shown, 1.0 - shown, u_isInverted);
}`;

type Layer = Extract<FrameItemDescriptor, { type: "layer" }>;

/** The clip's layers as one, cut out by the stencil's. */
export function cutWithStencil({
	renderer,
	id,
	textures,
	clip,
	stencil,
	mode,
}: {
	renderer: CanvasRenderer;
	/** Names the texture. */
	id: string;
	textures: Map<string, TextureUploadDescriptor>;
	clip: ClipPicture;
	stencil: ClipPicture;
	mode: MatteMode;
}): FrameItemDescriptor[] {
	const [first] = layersOf(clip);
	if (!first) return [];
	// Nothing there: all of it is outside the stencil.
	if (layersOf(stencil).length === 0) return isInverted(mode) ? clip.items : [];
	if (!pictureKit.start()) return clip.items;

	const { width, height } = renderer;
	const size = `${width}x${height}`;
	const [clipHash, stencilHash] = [pictureHash(clip, textures), pictureHash(stencil, textures)];
	const drawOver = (picture: ClipPicture, shade: 0 | 1) => () => {
		// Blend modes are for what is behind the finished layer, not for this black or white.
		const items = layersOf(picture).map((layer): Layer => ({ ...layer, blendMode: "normal" }));
		renderFrame({ width, height, clear: { color: [shade, shade, shade, 1] }, items });
		return getCompositorCanvas();
	};
	// Kept by content: a title that stands still is not drawn again for every frame of the video in it.
	const load = ({ name, picture, hash, shade }: { name: string; picture: ClipPicture; hash: string; shade: 0 | 1 }) =>
		pictureKit.upload({ key: `matte:${name}:${shade}`, source: drawOver(picture, shade), version: `${size}:${hash}` });

	textures.set(id, {
		kind: "rendered",
		id,
		contentHash: `matte:${mode}:${size}:${clipHash}<${stencilHash}`,
		width,
		height,
		draw: (context) => {
			const byBrightness = isByBrightness(mode);
			const cut = {
				u_black: load({ name: "clip", picture: clip, hash: clipHash, shade: 0 }),
				...(clip.opaque ? {} : { u_white: load({ name: "clip", picture: clip, hash: clipHash, shade: 1 }) }),
				u_stencilBlack: load({ name: `${id}:stencil`, picture: stencil, hash: stencilHash, shade: 0 }),
				...(byBrightness ? {} : { u_stencilWhite: load({ name: `${id}:stencil`, picture: stencil, hash: stencilHash, shade: 1 }) }),
			};
			pictureKit.resize({ width, height });
			const isDrawn = pictureKit.draw({
				shader: CUT,
				to: null,
				textures: cut,
				uniforms: { u_isOpaque: clip.opaque ? 1 : 0, u_isByBrightness: byBrightness ? 1 : 0, u_isInverted: isInverted(mode) ? 1 : 0 },
			});
			if (isDrawn) context.drawImage(pictureKit.canvas, 0, 0);
		},
	});
	return [
		{
			type: "layer",
			textureId: id,
			transform: { centerX: width / 2, centerY: height / 2, width, height, rotationDegrees: 0, flipX: false, flipY: false },
			opacity: 1,
			blendMode: first.blendMode,
			effectPassGroups: [],
			mask: null,
		},
	];
}
