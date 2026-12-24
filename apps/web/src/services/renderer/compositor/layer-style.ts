// Applies a clip's GPU effects and any running transition to its layer.

import { buildGaussianBlurPasses, intensityToSigma } from "@/effects/definitions/blur";
import { drawTransitionMask } from "@/transitions/mask";
import type { ActiveTransition } from "@/transitions/resolve";
import type { MaskShape } from "@/transitions/types";
import type { CanvasRenderer } from "../canvas-renderer";
import { limitsKey, type PlacedEffect, runEffects } from "../fx/limited-effects";
import type {
	FrameItemDescriptor,
	LayerMaskDescriptor,
	TextureCanvasDrawFn,
	TextureUploadDescriptor,
} from "./types";

type Layer = Extract<FrameItemDescriptor, { type: "layer" }>;

export function fullCanvasLayer({
	textureId,
	renderer,
	opacity,
}: {
	textureId: string;
	renderer: CanvasRenderer;
	opacity: number;
}): Layer {
	return {
		type: "layer",
		textureId,
		transform: {
			centerX: renderer.width / 2,
			centerY: renderer.height / 2,
			width: renderer.width,
			height: renderer.height,
			rotationDegrees: 0,
			flipX: false,
			flipY: false,
		},
		opacity,
		blendMode: "normal",
		effectPassGroups: [],
		mask: null,
	};
}

/** Narrows a layer's mask to the shape the transition is revealing. */
function transitionMask({
	renderer,
	path,
	textures,
	shape,
	existing,
}: {
	renderer: CanvasRenderer;
	path: string;
	textures: Map<string, TextureUploadDescriptor>;
	shape: MaskShape;
	existing: LayerMaskDescriptor | null;
}): LayerMaskDescriptor | null {
	// An inverted clip mask can't be combined here; keep the clip's own mask.
	if (existing?.inverted) return existing;

	const { width, height } = renderer;
	const base = existing ? textures.get(existing.textureId) : undefined;
	const id = `${path}:transition-mask`;
	const draw: TextureCanvasDrawFn = (ctx) => {
		if (base?.kind !== "rendered") {
			drawTransitionMask({ ctx, shape, width, height });
			return;
		}
		base.draw(ctx);
		const cut = new OffscreenCanvas(width, height);
		const cutContext = cut.getContext("2d");
		if (!cutContext) return;
		drawTransitionMask({ ctx: cutContext, shape, width, height });
		ctx.globalCompositeOperation = "destination-in";
		ctx.drawImage(cut, 0, 0);
		ctx.globalCompositeOperation = "source-over";
	};
	textures.set(id, {
		kind: "rendered",
		id,
		contentHash: `${JSON.stringify(shape)}:${width}x${height}:${base?.kind === "rendered" ? base.contentHash : ""}`,
		width,
		height,
		draw,
	});
	return { textureId: id, feather: existing?.feather ?? 0, inverted: false };
}

export function applyLayerStyle({
	renderer,
	path,
	textures,
	layer,
	gpuEffects,
	transition,
	sourceKey,
	drawSource,
	sourceSize,
}: {
	renderer: CanvasRenderer;
	path: string;
	textures: Map<string, TextureUploadDescriptor>;
	layer: Layer;
	gpuEffects: PlacedEffect[];
	transition: ActiveTransition | undefined;
	/** Changes whenever the unfiltered picture does. */
	sourceKey: string;
	drawSource: TextureCanvasDrawFn;
	sourceSize: { width: number; height: number };
}): { layer: Layer; flash: Layer | null } {
	const styled: Layer = { ...layer, transform: { ...layer.transform } };
	const effects = [...gpuEffects];

	for (const change of transition?.changes ?? []) {
		const { transform } = styled;
		transform.centerX += (change.dx ?? 0) * renderer.width;
		transform.centerY += (change.dy ?? 0) * renderer.height;
		transform.width = Math.max(1, transform.width * (change.scale ?? 1));
		transform.height = Math.max(1, transform.height * (change.scale ?? 1));
		transform.rotationDegrees += change.rotate ?? 0;
		styled.opacity *= Math.min(1, Math.max(0, change.opacity ?? 1));

		for (const effect of change.effects ?? []) {
			effects.push({ ...effect, time: transition?.seconds ?? 0 });
		}
		if (change.blur && change.blur > 0.5) {
			styled.effectPassGroups = [
				...styled.effectPassGroups,
				buildGaussianBlurPasses({
					sigmaX: intensityToSigma({ intensity: change.blur, resolution: renderer.width, reference: 1920 }),
					sigmaY: intensityToSigma({ intensity: change.blur, resolution: renderer.height, reference: 1080 }),
				}),
			];
		}
		if (change.mask) {
			styled.mask = transitionMask({
				renderer,
				path,
				textures,
				shape: change.mask,
				existing: styled.mask,
			});
		}
	}

	if (effects.length > 0) {
		const width = Math.max(1, Math.round(sourceSize.width));
		const height = Math.max(1, Math.round(sourceSize.height));
		const box = layer.transform;
		textures.set(layer.textureId, {
			kind: "rendered",
			id: layer.textureId,
			contentHash: `fx:${sourceKey}:${JSON.stringify(effects)}${limitsKey({ effects, width, height, box })}`,
			width,
			height,
			draw: (ctx) => {
				const plain = new OffscreenCanvas(width, height);
				const plainContext = plain.getContext("2d");
				if (!plainContext) return;
				drawSource(plainContext);
				ctx.drawImage(
					runEffects({ source: plain, width, height, effects, box }),
					0,
					0,
					width,
					height,
				);
			},
		});
	}

	let flash: Layer | null = null;
	const colour = transition?.flash;
	if (colour && colour.opacity > 0.001) {
		const id = `${path}:flash`;
		const { width, height } = renderer;
		textures.set(id, {
			kind: "rendered",
			id,
			contentHash: `flash:${colour.color}:${width}x${height}`,
			width,
			height,
			draw: (ctx) => {
				ctx.fillStyle = colour.color;
				ctx.fillRect(0, 0, width, height);
			},
		});
		flash = fullCanvasLayer({ textureId: id, renderer, opacity: colour.opacity });
	}

	return { layer: styled, flash };
}
