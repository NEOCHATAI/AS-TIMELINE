// Turns clips the engine can't draw by itself into flat layers: those that stand in
// space, sorted by distance, and those that are blurred along their way.

import type { Camera } from "@/space/camera";
import { type Matrix3, placeCamera, placeClip } from "@/space/camera";
import type { Shutter } from "@/compositing/motion-blur";
import type { FrameItemDescriptor, TextureUploadDescriptor } from "../compositor/types";
import type { AnyBaseNode } from "../nodes/base-node";
import { TextNode, type ResolvedTextNodeState } from "../nodes/text-node";
import type { ResolvedVisualNodeState } from "../nodes/visual-node";
import { cornersOf, motionTrail } from "./motion-trail";
import { spaceStage, type SpaceClip } from "./space-stage";

type Layer = Extract<FrameItemDescriptor, { type: "layer" }>;

export type StandingClip = SpaceClip & { blendMode: Layer["blendMode"] };

const AS_IT_IS: Matrix3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/**
 * What to film of a clip, or null for one that the engine draws. A clip that is
 * `isFlat` is only filmed for its motion blur and keeps its place among the
 * others. `rest` is never filmed: a flash covers the whole canvas.
 */
export function filmedClip({
	node,
	items,
	camera,
}: {
	node: AnyBaseNode;
	items: readonly FrameItemDescriptor[];
	camera: Camera;
}): { clip: StandingClip; rest: FrameItemDescriptor[]; isFlat: boolean } | null {
	const resolved = node.resolved as Partial<ResolvedVisualNodeState | ResolvedTextNodeState> | null | undefined;
	if (!resolved?.transform || !(resolved.space || resolved.shutter) || !spaceStage.isReady()) return null;
	const isOwn = (item: FrameItemDescriptor): item is Layer => item.type === "layer" && !item.textureId.endsWith(":flash");
	const layers = items.filter(isOwn);
	if (layers.length === 0) return null;
	const { canvas } = camera;
	const centre = node instanceof TextNode ? node.params.canvasCenter : { x: canvas.width / 2, y: canvas.height / 2 };
	const { x, y } = resolved.transform.position;
	const pivot = { x: centre.x + x, y: centre.y + y };
	const { space, shutter } = resolved;
	const placement = space ? placeClip({ space, pivot, camera }) : { forward: AS_IT_IS, back: AS_IT_IS, distance: 0, scale: 1 };
	const trail = shutter && spaceStage.canBlur() ? trailOf({ shutter, layers, pivot, canvas }) : null;
	if (!space && !trail) return null;
	return {
		clip: { layers, placement, trail, blendMode: layers[0].blendMode },
		rest: items.filter((item) => !isOwn(item)),
		isFlat: !space,
	};
}

function trailOf({ shutter, layers, pivot, canvas }: { shutter: Shutter; layers: readonly Layer[]; pivot: { x: number; y: number }; canvas: Camera["canvas"] }) {
	const now = shutter.momentAt(shutter.now).pose.position;
	return motionTrail({
		shutter,
		canvas,
		corners: layers.flatMap(({ transform }) => cornersOf(transform)),
		place: ({ pose: { position }, space, camera }) =>
			space
				? placeClip({
						space,
						// Counted from the pivot of this frame, which leaves out what a preset does to text.
						pivot: { x: pivot.x + position.x - now.x, y: pivot.y + position.y - now.y },
						camera: placeCamera({ settings: camera, canvas }),
					}).forward
				: AS_IT_IS,
	});
}

/** Far to near. Clips that just lie over each other share one picture; blend modes need their own. */
function shotsOf(clips: readonly StandingClip[]): StandingClip[][] {
	const shots: StandingClip[][] = [];
	for (const clip of clips.toSorted((a, b) => b.placement.distance - a.placement.distance)) {
		const last = shots.at(-1);
		if (last && clip.blendMode === "normal" && last[0].blendMode === "normal") last.push(clip);
		else shots.push([clip]);
	}
	return shots;
}

export function filmClips({
	clips,
	camera,
	textures,
	id,
}: {
	clips: readonly StandingClip[];
	camera: Camera;
	/** The pictures of these clips are taken out, unless the engine has to draw them first. */
	textures: Map<string, TextureUploadDescriptor>;
	id: string;
}): Layer[] {
	const { width, height } = camera.canvas;
	const pictures = new Map<string, TextureUploadDescriptor>();
	const forEngine = spaceStage.engineTextures(clips);
	for (const { textureId, mask } of clips.flatMap(({ layers }) => layers)) {
		for (const used of [textureId, mask?.textureId]) {
			const texture = used ? textures.get(used) : undefined;
			if (!used || !texture) continue;
			pictures.set(used, texture);
			if (!forEngine.has(used)) textures.delete(used);
		}
	}
	return shotsOf(clips).map((shot, index) => {
		const textureId = `${id}:${index}`;
		textures.set(textureId, {
			kind: "rendered",
			id: textureId,
			contentHash: spaceStage.key({ clips: shot, camera, textures: pictures }),
			width,
			height,
			draw: (context) => {
				const picture = spaceStage.film({ clips: shot, camera, textures: pictures });
				if (picture) context.drawImage(picture, 0, 0, width, height);
			},
		});
		return {
			type: "layer",
			textureId,
			transform: { centerX: width / 2, centerY: height / 2, width, height, rotationDegrees: 0, flipX: false, flipY: false },
			opacity: 1,
			blendMode: shot[0].blendMode,
			effectPassGroups: [],
			mask: null,
		};
	});
}
