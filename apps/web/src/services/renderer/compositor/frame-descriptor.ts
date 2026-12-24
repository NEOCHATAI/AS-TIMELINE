import { drawCssBackground } from "@/gradients";
import { incrementCounter } from "@/diagnostics/render-perf";
import type { AnyBaseNode } from "../nodes/base-node";
import type { CanvasRenderer } from "../canvas-renderer";
import { BlurBackgroundNode } from "../nodes/blur-background-node";
import { ColorNode } from "../nodes/color-node";
import { EffectLayerNode } from "../nodes/effect-layer-node";
import {
	GraphicNode,
	type ResolvedGraphicNodeState,
} from "../nodes/graphic-node";
import { ImageNode } from "../nodes/image-node";
import { RootNode } from "../nodes/root-node";
import { StickerNode } from "../nodes/sticker-node";
import { TextNode } from "../nodes/text-node";
import { VideoNode } from "../nodes/video-node";
import type { ResolvedVisualSourceNodeState } from "../nodes/visual-node";
import type {
	FrameDescriptor,
	FrameItemDescriptor,
	QuadTransformDescriptor,
	TextureUploadDescriptor,
} from "./types";
import { DEFAULT_GRAPHIC_SOURCE_SIZE } from "@/graphics";
import type { ActiveTransition } from "@/transitions/resolve";
import { identityKey } from "./identity-key";
import { composeTransition, type ClipPicture } from "../fx/transition-layer";
import { placeCamera, type Camera } from "@/space/camera";
import { filmClips, filmedClip, type StandingClip } from "../space/film-clips";
import { applyLayerStyle } from "./layer-style";
import { buildMaskLayers } from "./mask-layers";
import { cutWithStencil } from "./matte-picture";
import {
	describeTextPicture,
	placeTextPicture,
	textEffectPasses,
} from "./text-picture";

export async function buildFrameDescriptor({
	node,
	renderer,
	path = "root",
}: {
	node: AnyBaseNode;
	renderer: CanvasRenderer;
	/** Starts the names of the textures, so pictures drawn for one frame keep theirs apart. */
	path?: string;
}): Promise<{
	frame: FrameDescriptor;
	textures: TextureUploadDescriptor[];
	/** Something in the picture covers all of it. */
	isCovered: boolean;
}> {
	const items: FrameItemDescriptor[] = [];
	const textures = new Map<string, TextureUploadDescriptor>();

	await collectNode({
		node,
		renderer,
		path,
		items,
		textures,
	});
	const covers = (child: AnyBaseNode) => {
		if (child instanceof ColorNode || child instanceof BlurBackgroundNode) return true;
		if (runningTransition(child)) return false;
		const own = items.filter((item) => item.type === "layer" && item.textureId.startsWith(`${path}:${node.children.indexOf(child)}:`));
		return coversCanvas({ node: child, items: own, renderer });
	};

	incrementCounter({ name: "frameItems", by: items.length });
	incrementCounter({ name: "frameTextures", by: textures.size });

	return {
		frame: {
			width: renderer.width,
			height: renderer.height,
			clear: {
				color: [0, 0, 0, 1],
			},
			items,
		},
		textures: [...textures.values()],
		isCovered: node.children.some(covers),
	};
}

async function collectNode({
	node,
	renderer,
	path,
	items,
	textures,
	camera = placeCamera({ canvas: { width: renderer.width, height: renderer.height } }),
}: {
	node: AnyBaseNode;
	renderer: CanvasRenderer;
	path: string;
	items: FrameItemDescriptor[];
	textures: Map<string, TextureUploadDescriptor>;
	camera?: Camera;
}): Promise<void> {
	if (node instanceof RootNode) {
		const clips = node.children.filter((child) => !node.stencils.has(child));
		await collectClips({ root: node, clips, renderer, path, filmPath: `${path}:space`, items, textures, camera: activeCamera({ node, renderer }) });
		return;
	}

	if (node instanceof ColorNode) {
		const textureId = `${path}:color`;
		const { width, height } = renderer;
		textures.set(textureId, {
			kind: "rendered",
			id: textureId,
			contentHash: `color:${node.params.color}:${width}x${height}`,
			width,
			height,
			draw: (ctx) => {
				if (/gradient\(/i.test(node.params.color)) {
					drawCssBackground({ ctx, width, height, css: node.params.color });
				} else {
					ctx.fillStyle = node.params.color;
					ctx.fillRect(0, 0, width, height);
				}
			},
		});
		items.push({
			type: "layer",
			textureId,
			transform: fullCanvasTransform(renderer),
			opacity: 1,
			blendMode: "normal",
			effectPassGroups: [],
			mask: null,
		});
		return;
	}

	if (node instanceof EffectLayerNode) {
		if (!node.resolved) {
			return;
		}
		if (node.resolved.gpuEffects.length > 0) {
			items.push({
				type: "gpuSceneEffect",
				effects: node.resolved.gpuEffects,
			});
		} else if (node.resolved.passes.length > 0) {
			items.push({
				type: "sceneEffect",
				effectPassGroups: [node.resolved.passes],
			});
		}
		return;
	}

	if (node instanceof BlurBackgroundNode) {
		if (!node.resolved) {
			return;
		}
		const textureId = `${path}:blur-background`;
		const { width, height } = renderer;
		const { backdropSource, passes } = node.resolved;
		// Backdrop pixels come from a decoded video/image frame whose identity
		// already changes when it changes. Hashing the source reference is
		// enough to let us skip redraws on frozen frames.
		const contentHash = `blur:${identityKey(backdropSource.source)}:${backdropSource.version ?? ""}:${backdropSource.width}x${backdropSource.height}:${width}x${height}`;
		textures.set(textureId, {
			kind: "rendered",
			id: textureId,
			contentHash,
			width,
			height,
			draw: (ctx) => {
				const coverScale = Math.max(
					width / backdropSource.width,
					height / backdropSource.height,
				);
				const scaledWidth = backdropSource.width * coverScale;
				const scaledHeight = backdropSource.height * coverScale;
				const offsetX = (width - scaledWidth) / 2;
				const offsetY = (height - scaledHeight) / 2;
				ctx.drawImage(
					backdropSource.source,
					offsetX,
					offsetY,
					scaledWidth,
					scaledHeight,
				);
			},
		});
		items.push({
			type: "layer",
			textureId,
			transform: fullCanvasTransform(renderer),
			opacity: 1,
			blendMode: "normal",
			effectPassGroups: [passes],
			mask: null,
		});
		return;
	}

	if (
		node instanceof VideoNode ||
		node instanceof ImageNode ||
		node instanceof StickerNode ||
		node instanceof GraphicNode
	) {
		await collectVisualSourceNode({
			node,
			renderer,
			path,
			items,
			textures,
		});
		return;
	}

	if (node instanceof TextNode) {
		collectTextNode({
			node,
			renderer,
			path,
			items,
			textures,
			camera,
		});
	}
}

/** Puts clips of one timeline over each other, in the order given. */
async function collectClips({
	root,
	clips,
	renderer,
	path,
	filmPath,
	items,
	textures,
	camera,
}: {
	root: RootNode;
	clips: readonly AnyBaseNode[];
	renderer: CanvasRenderer;
	path: string;
	/** Names the pictures of clips that stand in space together. */
	filmPath: string;
	items: FrameItemDescriptor[];
	textures: Map<string, TextureUploadDescriptor>;
	camera: Camera;
}): Promise<void> {
	// Clips that stand in space, until something flat has to go on top of them.
	const standing: StandingClip[] = [];
	let shots = 0;
	const film = () => {
		if (standing.length === 0) return;
		items.push(...filmClips({ clips: standing.splice(0), camera, textures, id: `${filmPath}:${shots++}` }));
	};
	// Clips on their way out, waiting for the one that replaces them.
	const leaving = new Map<string, ClipPicture>();
	for (const child of clips) {
		const childPath = `${path}:${root.children.indexOf(child)}`;
		const transition = runningTransition(child);
		const matte = root.mattes.get(child);
		let own: FrameItemDescriptor[] = [];
		await collectNode({ node: child, renderer, path: childPath, items: own, textures, camera });
		const filmed = filmedClip({ node: child, items: own, camera });
		const isStanding = filmed && !filmed.isFlat && !transition && !matte;
		if (isStanding) {
			standing.push(filmed.clip);
			if (filmed.rest.length === 0) continue;
			own = filmed.rest;
		}
		if (own.length === 0 && !transition) continue;
		film();
		if (filmed && !isStanding) {
			// The camera's lens blur is only for clips that stand in space.
			own = [...filmClips({ clips: [filmed.clip], camera: filmed.isFlat ? { ...camera, blur: 0 } : camera, textures, id: `${childPath}:space` }), ...filmed.rest];
		}
		if (!transition && !matte) {
			items.push(...own);
			continue;
		}
		let opaque = !filmed && coversCanvas({ node: child, items: own, renderer });
		if (matte) {
			const stencil: FrameItemDescriptor[] = [];
			await collectClips({ root, clips: matte.stencils, renderer, path, filmPath: `${childPath}:stencil-space`, items: stencil, textures, camera });
			own = cutWithStencil({
				renderer,
				id: `${childPath}:matte`,
				textures,
				clip: { items: own, opaque },
				stencil: { items: stencil, opaque: false },
				mode: matte.mode,
			});
			opaque = false;
		}
		if (!transition) {
			items.push(...own);
			continue;
		}
		items.push(...applyShaderTransitions({ picture: { items: own, opaque }, transition, leaving, renderer, path: childPath, textures }));
	}
	film();
	// The next clip has nothing to show (still loading, say), so these just stay.
	for (const { items: waiting } of leaving.values()) items.push(...waiting);
}

/** The camera layer that counts now: the top one, or the standard camera without any. */
function activeCamera({ node, renderer }: { node: RootNode; renderer: CanvasRenderer }): Camera {
	const layers = node.children.filter((child): child is EffectLayerNode => child instanceof EffectLayerNode);
	return placeCamera({
		settings: layers.findLast(({ resolved }) => resolved?.camera)?.resolved?.camera,
		canvas: { width: renderer.width, height: renderer.height },
	});
}

function runningTransition(node: AnyBaseNode): ActiveTransition | null {
	const resolved = node.resolved as { transition?: ActiveTransition } | null | undefined;
	const transition = resolved?.transition;
	return transition && transition.shaders.length > 0 ? transition : null;
}

function applyShaderTransitions({
	picture,
	transition,
	leaving,
	renderer,
	path,
	textures,
}: {
	picture: ClipPicture;
	transition: ActiveTransition;
	leaving: Map<string, ClipPicture>;
	renderer: CanvasRenderer;
	path: string;
	textures: Map<string, TextureUploadDescriptor>;
}): FrameItemDescriptor[] {
	let current = picture;
	for (const [index, shader] of transition.shaders.entries()) {
		if (shader.side === "from" && shader.link) {
			leaving.set(shader.link, current);
			return [];
		}
		const isArriving = shader.side === "to";
		const other = isArriving && shader.link ? leaving.get(shader.link) : undefined;
		if (shader.link) leaving.delete(shader.link);
		current = composeTransition({
			renderer,
			id: `${path}:shader-transition:${index}`,
			textures,
			shader,
			seconds: transition.seconds,
			from: isArriving ? (other ?? null) : current,
			to: isArriving ? current : null,
		});
	}
	return current.items;
}

/** True for a plain video that fills the canvas: nothing shows through it. */
function coversCanvas({
	node,
	items,
	renderer,
}: {
	node: AnyBaseNode;
	items: FrameItemDescriptor[];
	renderer: CanvasRenderer;
}): boolean {
	const [layer] = items;
	if (!(node instanceof VideoNode) || node.params.nested || items.length !== 1 || layer.type !== "layer") return false;
	// Cut out by a stencil, say: then it is a picture of the canvas, not the video itself.
	if (!layer.textureId.endsWith(":source")) return false;
	if ((node.resolved?.gpuEffects.length ?? 0) > 0 || layer.effectPassGroups.length > 0) return false;
	const { transform, opacity, mask } = layer;
	return (
		mask === null &&
		opacity >= 1 &&
		transform.rotationDegrees === 0 &&
		transform.centerX - transform.width / 2 <= 0.01 &&
		transform.centerY - transform.height / 2 <= 0.01 &&
		transform.centerX + transform.width / 2 >= renderer.width - 0.01 &&
		transform.centerY + transform.height / 2 >= renderer.height - 0.01
	);
}

async function collectVisualSourceNode({
	node,
	renderer,
	path,
	items,
	textures,
}: {
	node: VideoNode | ImageNode | StickerNode | GraphicNode;
	renderer: CanvasRenderer;
	path: string;
	items: FrameItemDescriptor[];
	textures: Map<string, TextureUploadDescriptor>;
}) {
	if (!node.resolved) {
		return;
	}

	const source =
		node instanceof GraphicNode
			? node.getSource({ resolvedParams: node.resolved.resolvedParams })
			: node.resolved.source;
	if (!source) {
		return;
	}

	const sourceWidth =
		node instanceof GraphicNode
			? DEFAULT_GRAPHIC_SOURCE_SIZE
			: (node.resolved as ResolvedVisualSourceNodeState).sourceWidth;
	const sourceHeight =
		node instanceof GraphicNode
			? DEFAULT_GRAPHIC_SOURCE_SIZE
			: (node.resolved as ResolvedVisualSourceNodeState).sourceHeight;

	const version =
		node instanceof GraphicNode
			? undefined
			: (node.resolved as ResolvedVisualSourceNodeState).sourceVersion;
	const textureId = `${path}:source`;
	const external: TextureUploadDescriptor = {
		kind: "external",
		id: textureId,
		source,
		version,
		width: sourceWidth,
		height: sourceHeight,
	};
	textures.set(textureId, external);

	const transform = computeVisualTransform({
		renderer,
		resolved: node.resolved,
		sourceWidth,
		sourceHeight,
	});
	const { mask, strokeLayer } = buildMaskLayers({
		masks: node.resolved.masks,
		renderer,
		path,
		transform,
		textures,
	});

	const { layer, flash } = applyLayerStyle({
		renderer,
		path,
		textures,
		layer: {
			type: "layer",
			textureId,
			transform,
			opacity: node.resolved.opacity,
			blendMode: node.params.blendMode ?? "normal",
			effectPassGroups: node.resolved.effectPasses,
			mask,
		},
		gpuEffects: node.resolved.gpuEffects,
		transition: node.resolved.transition,
		// Graphics redraw into one canvas, so their settings are part of the key.
		sourceKey: `${identityKey(source)}:${version ?? ""}:${node instanceof GraphicNode ? JSON.stringify(node.resolved.resolvedParams) : ""}`,
		drawSource: (ctx) => ctx.drawImage(source, 0, 0, sourceWidth, sourceHeight),
		sourceSize: { width: sourceWidth, height: sourceHeight },
	});
	items.push(layer);
	if (strokeLayer) {
		items.push(strokeLayer);
	}
	if (flash) {
		items.push(flash);
	}
}

function collectTextNode({
	node,
	renderer,
	path,
	items,
	textures,
	camera,
}: {
	node: TextNode;
	renderer: CanvasRenderer;
	path: string;
	items: FrameItemDescriptor[];
	textures: Map<string, TextureUploadDescriptor>;
	camera: Camera;
}) {
	if (!node.resolved) {
		return;
	}

	const textureId = `${path}:text`;
	const { width, height } = renderer;
	const picture = describeTextPicture({ node, width, height, camera });
	const { region, density, contentHash, draw } = picture;
	textures.set(textureId, {
		kind: "rendered",
		id: textureId,
		contentHash,
		width: Math.round(region.width * density),
		height: Math.round(region.height * density),
		draw,
	});
	const { layer, flash } = applyLayerStyle({
		renderer,
		path,
		textures,
		layer: {
			type: "layer",
			textureId,
			transform: placeTextPicture({ node, region, width, height }),
			opacity: node.resolved.opacity * (node.resolved.motion?.opacity ?? 1),
			blendMode: node.params.blendMode ?? "normal",
			effectPassGroups: textEffectPasses({ node, width, height }),
			mask: null,
		},
		gpuEffects: node.resolved.gpuEffects,
		transition: node.resolved.transition,
		sourceKey: contentHash,
		drawSource: draw,
		sourceSize: { width, height },
	});
	items.push(layer);
	if (flash) {
		items.push(flash);
	}
}

function computeVisualTransform({
	renderer,
	resolved,
	sourceWidth,
	sourceHeight,
}: {
	renderer: CanvasRenderer;
	resolved: ResolvedVisualSourceNodeState | ResolvedGraphicNodeState;
	sourceWidth: number;
	sourceHeight: number;
}): QuadTransformDescriptor {
	const containScale = Math.min(
		renderer.width / sourceWidth,
		renderer.height / sourceHeight,
	);
	const scaledWidth = sourceWidth * containScale * resolved.transform.scaleX;
	const scaledHeight = sourceHeight * containScale * resolved.transform.scaleY;
	const absWidth = Math.abs(scaledWidth);
	const absHeight = Math.abs(scaledHeight);

	return {
		centerX: renderer.width / 2 + resolved.transform.position.x,
		centerY: renderer.height / 2 + resolved.transform.position.y,
		width: absWidth,
		height: absHeight,
		rotationDegrees: resolved.transform.rotate,
		flipX: scaledWidth < 0,
		flipY: scaledHeight < 0,
	};
}

function fullCanvasTransform(
	renderer: CanvasRenderer,
): QuadTransformDescriptor {
	return {
		centerX: renderer.width / 2,
		centerY: renderer.height / 2,
		width: renderer.width,
		height: renderer.height,
		rotationDegrees: 0,
		flipX: false,
		flipY: false,
	};
}
