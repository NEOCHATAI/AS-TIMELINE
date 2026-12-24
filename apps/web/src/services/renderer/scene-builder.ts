import type { SceneTracks, TimelineElement, TimelineTrack } from "@/timeline";
import type { MediaAsset } from "@/media/types";
import { isController } from "@/compositing/controller";
import { hasPicture, linkMattes } from "@/compositing/matte";
import { type OpenShutter, shutterAngleOf, shutterFor } from "@/compositing/motion-blur";
import { createRig, type Rig } from "@/compositing/rig";
import { compositingOf } from "@/compositing/types";
import { type NodeMatte, RootNode } from "./nodes/root-node";
import { VideoNode } from "./nodes/video-node";
import { ImageNode } from "./nodes/image-node";
import { TextNode } from "./nodes/text-node";
import { StickerNode } from "./nodes/sticker-node";
import { GraphicNode } from "./nodes/graphic-node";
import { ColorNode } from "./nodes/color-node";
import { BlurBackgroundNode } from "./nodes/blur-background-node";
import { EffectLayerNode } from "./nodes/effect-layer-node";
import type { AnyBaseNode } from "./nodes/base-node";
import type { TBackground, TCanvasSize } from "@/project/types";
import { DEFAULT_BACKGROUND_BLUR_INTENSITY } from "@/background/blur";
import { linkTrackTransitions } from "@/transitions/resolve";
import { prepareShaders } from "./fx/prepare-shaders";
import {
	buildTransformFromParams,
	readBlendModeFromParams,
	readOpacityFromParams,
} from "@/rendering";

const PREVIEW_MAX_IMAGE_SIZE = 2048;

const NO_CLIPS: ReadonlySet<string> = new Set();

/** `needed` clips are there even when they are hidden: others are cut out by them. */
function getVisibleSortedElements({ track, needed = NO_CLIPS }: { track: TimelineTrack; needed?: ReadonlySet<string> }) {
	const isTrackHidden = "hidden" in track && track.hidden;
	return track.elements
		.filter((element) => needed.has(element.id) || !(isTrackHidden || ("hidden" in element && element.hidden)))
		.slice()
		.sort((a, b) => {
			if (a.startTime !== b.startTime) return a.startTime - b.startTime;
			return a.id.localeCompare(b.id);
		});
}

/** Builds the timeline inside a clip; null for a clip of a file, or one that would contain itself. */
type Nest = (clip: { element: TimelineElement; asset: MediaAsset }) => { nested: RootNode } | null;

/** What the preview reads: the light copy, where there is one and it should. */
function footageOf({ asset, usesProxies }: { asset: MediaAsset; usesProxies?: boolean }): { mediaId: string; file: File } {
	return usesProxies && asset.proxy ? { mediaId: `${asset.id}.proxy`, file: asset.proxy } : { mediaId: asset.id, file: asset.file };
}

function buildTrackNodes({
	tracks,
	mediaMap,
	canvasSize,
	isPreview,
	usesProxies,
	owner,
	nest,
	stencils,
	rig,
	shutterOf,
}: {
	tracks: TimelineTrack[];
	mediaMap: Map<string, MediaAsset>;
	canvasSize: TCanvasSize;
	isPreview?: boolean;
	usesProxies?: boolean;
	owner: string;
	nest: Nest;
	stencils: ReadonlySet<string>;
	rig: Rig;
	shutterOf: (element: TimelineElement) => OpenShutter | undefined;
}): { nodes: AnyBaseNode[]; byClip: Map<string, AnyBaseNode> } {
	const nodes: AnyBaseNode[] = [];
	const byClip = new Map<string, AnyBaseNode>();

	for (const track of tracks) {
		const elements = getVisibleSortedElements({ track, needed: stencils });
		const transitionsById = linkTrackTransitions(
			elements.filter((element) => element.type !== "audio"),
		);

		for (const element of elements) {
			const transitions = transitionsById.get(element.id);
			const add = (node: AnyBaseNode) => {
				nodes.push(node);
				byClip.set(element.id, node);
			};
			if (isController(element)) continue;
			const moved = { transitions, carriedBy: rig.carriedBy(element) ?? undefined, shutter: shutterOf(element) };
			if (element.type === "effect") {
				add(
					new EffectLayerNode({
						effectType: element.effectType,
						effectParams: element.params,
						animations: element.animations,
						timeOffset: element.startTime,
						duration: element.duration,
					}),
				);
				continue;
			}

			if (element.type === "video" || element.type === "image") {
				const mediaAsset = mediaMap.get(element.mediaId);
				const inside = mediaAsset && nest({ element, asset: mediaAsset });
				if (!mediaAsset?.file || (!mediaAsset.url && !inside)) {
					continue;
				}
				const { url = "" } = mediaAsset;

				if (element.type === "video" && mediaAsset.type === "video") {
					add(
						new VideoNode({
							...inside,
							...footageOf({ asset: mediaAsset, usesProxies }),
							owner: `${owner}${element.id}`,
							isPreview,
							url,
							duration: element.duration,
							timeOffset: element.startTime,
							trimStart: element.trimStart,
							trimEnd: element.trimEnd,
							retime: element.retime,
							stabilizer: element.stabilizer,
							cutout: element.cutout,
							mattes: element.cutout && mediaAsset.mattes,
							params: element.params,
							transform: buildTransformFromParams({ params: element.params }),
							animations: element.animations,
							opacity: readOpacityFromParams({ params: element.params }),
							blendMode: readBlendModeFromParams({ params: element.params }),
							effects: element.effects ?? [],
							masks: element.masks ?? [],
							...moved,
						}),
					);
				}
				if (element.type === "image" && mediaAsset.type === "image") {
					add(
						new ImageNode({
							url,
							params: element.params,
							duration: element.duration,
							timeOffset: element.startTime,
							trimStart: element.trimStart,
							trimEnd: element.trimEnd,
							transform: buildTransformFromParams({ params: element.params }),
							animations: element.animations,
							opacity: readOpacityFromParams({ params: element.params }),
							blendMode: readBlendModeFromParams({ params: element.params }),
							effects: element.effects ?? [],
							masks: element.masks ?? [],
							...(isPreview && {
								maxSourceSize: PREVIEW_MAX_IMAGE_SIZE,
							}),
							...moved,
						}),
					);
				}
			}

			if (element.type === "text") {
				add(
					new TextNode({
						...element,
						transform: buildTransformFromParams({ params: element.params }),
						opacity: readOpacityFromParams({ params: element.params }),
						blendMode: readBlendModeFromParams({ params: element.params }),
						canvasCenter: { x: canvasSize.width / 2, y: canvasSize.height / 2 },
						canvasHeight: canvasSize.height,
						textBaseline: "middle",
						effects: element.effects ?? [],
						...moved,
					}),
				);
			}

			if (element.type === "sticker") {
				add(
					new StickerNode({
						stickerId: element.stickerId,
						params: element.params,
						intrinsicWidth: element.intrinsicWidth,
						intrinsicHeight: element.intrinsicHeight,
						duration: element.duration,
						timeOffset: element.startTime,
						trimStart: element.trimStart,
						trimEnd: element.trimEnd,
						transform: buildTransformFromParams({ params: element.params }),
						animations: element.animations,
						opacity: readOpacityFromParams({ params: element.params }),
						blendMode: readBlendModeFromParams({ params: element.params }),
						effects: element.effects ?? [],
						...moved,
					}),
				);
			}

			if (element.type === "graphic") {
				add(
					new GraphicNode({
						definitionId: element.definitionId,
						params: element.params,
						duration: element.duration,
						timeOffset: element.startTime,
						trimStart: element.trimStart,
						trimEnd: element.trimEnd,
						transform: buildTransformFromParams({ params: element.params }),
						animations: element.animations,
						opacity: readOpacityFromParams({ params: element.params }),
						blendMode: readBlendModeFromParams({ params: element.params }),
						effects: element.effects ?? [],
						masks: element.masks ?? [],
						...moved,
					}),
				);
			}
		}
	}

	return { nodes, byClip };
}

function buildBlurBackgroundNodes({
	track,
	mediaMap,
	blurIntensity,
	isPreview,
	usesProxies,
	nest,
}: {
	track: TimelineTrack | undefined;
	mediaMap: Map<string, MediaAsset>;
	blurIntensity: number;
	isPreview?: boolean;
	usesProxies?: boolean;
	nest: Nest;
}): AnyBaseNode[] {
	if (!track) {
		return [];
	}

	const nodes: AnyBaseNode[] = [];
	const elements = getVisibleSortedElements({ track });

	for (const element of elements) {
		if (element.type !== "video" && element.type !== "image") {
			continue;
		}

		const mediaAsset = mediaMap.get(element.mediaId);
		const inside = mediaAsset && nest({ element, asset: mediaAsset });
		if (
			!mediaAsset?.file ||
			(!mediaAsset.url && !inside) ||
			(mediaAsset.type !== "video" && mediaAsset.type !== "image")
		) {
			continue;
		}

		nodes.push(
			new BlurBackgroundNode({
				...inside,
				...(mediaAsset.type === "video" ? footageOf({ asset: mediaAsset, usesProxies }) : { mediaId: mediaAsset.id, file: mediaAsset.file }),
				owner: inside ? `behind:${element.id}` : element.id,
				isPreview,
				url: mediaAsset.url ?? "",
				mediaType: mediaAsset.type,
				duration: element.duration,
				timeOffset: element.startTime,
				trimStart: element.trimStart,
				trimEnd: element.trimEnd,
				retime: element.type === "video" ? element.retime : undefined,
				stabilizer: element.type === "video" ? element.stabilizer : undefined,
				blurIntensity,
			}),
		);
	}

	return nodes;
}

function nodeMattes({
	tracks,
	stencilsOf,
	byClip,
}: {
	tracks: readonly TimelineTrack[];
	stencilsOf: ReadonlyMap<string, readonly string[]>;
	byClip: ReadonlyMap<string, AnyBaseNode>;
}): Map<AnyBaseNode, NodeMatte> {
	const mattes = new Map<AnyBaseNode, NodeMatte>();
	for (const element of tracks.flatMap((track): readonly TimelineElement[] => track.elements)) {
		const node = byClip.get(element.id);
		const { matte } = compositingOf(element);
		const ids = stencilsOf.get(element.id);
		if (node && matte && ids) mattes.set(node, { mode: matte.mode, stencils: ids.flatMap((id) => byClip.get(id) ?? []) });
	}
	return mattes;
}

export type BuildSceneParams = {
	canvasSize: TCanvasSize;
	tracks: SceneTracks;
	mediaAssets: MediaAsset[];
	duration: number;
	background: TBackground;
	isPreview?: boolean;
	/** Plays the light copies of videos that have one. */
	usesProxies?: boolean;
	/** For the timeline inside a clip: the clips around it, and the only picture track to show. */
	within?: { owner: string; sceneIds: readonly string[]; angle?: string; shutterAngle: number };
};

export function buildScene({
	canvasSize,
	tracks,
	mediaAssets,
	duration,
	background,
	isPreview,
	usesProxies,
	within,
}: BuildSceneParams) {
	const rootNode = new RootNode({ duration });
	prepareShaders(tracks);
	const mediaMap = new Map(mediaAssets.map((m) => [m.id, m]));

	const owner = within ? `${within.owner}/` : "";
	const sceneIds = within?.sceneIds ?? [];
	const shutterAngle = within?.shutterAngle ?? shutterAngleOf(tracks);
	const nest: Nest = ({ element, asset: { nested } }) => {
		if (!nested || sceneIds.includes(nested.sceneId)) return null;
		return {
			nested: buildScene({
				canvasSize,
				tracks: nested.tracks,
				mediaAssets,
				duration,
				background: { type: "color", color: "transparent" },
				isPreview,
				usesProxies,
				within: {
					owner: `${owner}${element.id}`,
					sceneIds: [...sceneIds, nested.sceneId],
					shutterAngle,
					angle: nested.isMulticam && element.type === "video" ? (element.angle ?? nested.tracks.main.id) : undefined,
				},
			}),
		};
	};

	const allTracks = [...tracks.overlay, tracks.main];
	const angle = allTracks.find(({ id }) => id === within?.angle);
	const shownTracks: TimelineTrack[] = angle ? [{ ...angle, hidden: false }] : allTracks;
	const mainTrack = tracks.main.hidden ? undefined : tracks.main;
	const links = linkMattes({ tracks: shownTracks });
	const rig = createRig({ tracks: allTracks, canvas: canvasSize, mediaAssets });

	const { nodes: allNodes, byClip } = buildTrackNodes({
		tracks: shownTracks.toReversed(),
		mediaMap,
		canvasSize,
		isPreview,
		owner,
		nest,
		stencils: links.stencils,
		rig,
		shutterOf: (element) => (hasPicture(element) ? (shutterFor({ element, tracks, rig, angle: shutterAngle, isPreview }) ?? undefined) : undefined),
	});

	if (background.type === "blur") {
		const blurNodes = buildBlurBackgroundNodes({
			track: mainTrack,
			mediaMap,
			blurIntensity:
				background.blurIntensity ?? DEFAULT_BACKGROUND_BLUR_INTENSITY,
			isPreview,
			nest,
		});
		for (const node of blurNodes) {
			rootNode.add(node);
		}
	} else if (
		background.type === "color" &&
		background.color !== "transparent"
	) {
		rootNode.add(new ColorNode({ color: background.color }));
	}

	for (const node of allNodes) {
		rootNode.add(node);
	}
	if (links.stencils.size > 0) {
		rootNode.mattes = nodeMattes({ tracks: shownTracks, stencilsOf: links.stencilsOf, byClip });
		rootNode.stencils = new Set([...links.stencils].flatMap((id) => byClip.get(id) ?? []));
	}

	return rootNode;
}
