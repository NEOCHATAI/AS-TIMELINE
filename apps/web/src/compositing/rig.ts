// Clips that move with other clips: where each one is at any moment, with
// everything it hangs on. Drawing, the frame in the preview and tracking all ask here.

import { DEFAULT_GRAPHIC_SOURCE_SIZE } from "@/graphics/types";
import type { MediaAsset } from "@/media/types";
import { hasMotion, moveTransform, originShift, resolveMotion } from "@/motion/resolve-motion";
import type { MotionState } from "@/motion/types";
import { buildTransformFromParams, type Transform } from "@/rendering";
import { resolveTransformAtTime } from "@/rendering/animation-values";
import { STICKER_INTRINSIC_SIZE_FALLBACK } from "@/stickers/intrinsic-size";
import { type Matrix, multiply } from "@/text/animation/matrix";
import { getTextMeasurementContext, measureTextElement } from "@/text/measure-element";
import type { TextElement, TimelineElement, VisualElement } from "@/timeline";
import { linkedClips } from "./clip-link";
import { hasPlace, type MatteTrack } from "./matte";
import { carry, invertMatrix, poseMatrix } from "./pose";
import { type ClipLink, compositingOf } from "./types";

interface Size {
	width: number;
	height: number;
}

/** What a clip is moved by at a moment of the timeline. Null: nothing. */
export type CarriedBy = (time: number) => Matrix | null;

export interface Rig {
	/** Null for a clip that doesn't move with another one. */
	carriedBy: (element: TimelineElement) => CarriedBy | null;
	/** Where a clip is: its own settings, keyframes, formulas and motion presets, then what it moves with. */
	poseOf: (at: { element: VisualElement; time: number }) => Transform;
	/** The same for a clip that may be cut in pieces. Null when it is gone. */
	poseOfLink: (at: { link: ClipLink; time: number }) => Transform | null;
}

const within = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));

const endOf = ({ startTime, duration }: TimelineElement) => startTime + duration;

export function createRig({
	tracks,
	canvas,
	mediaAssets,
}: {
	tracks: readonly MatteTrack[];
	canvas: Size;
	mediaAssets: readonly MediaAsset[];
}): Rig {
	const carriers = new Map<string, ((time: number, trail: readonly string[]) => Matrix | null) | null>();
	const placed = tracks.flatMap(({ id, elements }) => elements.map((element) => ({ trackId: id, element })));
	const pictures = placed.filter((clip): clip is { trackId: string; element: VisualElement } => hasPlace(clip.element));

	const sizeOf = (element: Exclude<VisualElement, TextElement>): Size => {
		if (element.type === "graphic") return { width: DEFAULT_GRAPHIC_SOURCE_SIZE, height: DEFAULT_GRAPHIC_SOURCE_SIZE };
		if (element.type === "sticker") {
			return { width: element.intrinsicWidth ?? STICKER_INTRINSIC_SIZE_FALLBACK, height: element.intrinsicHeight ?? STICKER_INTRINSIC_SIZE_FALLBACK };
		}
		const asset = mediaAssets.find(({ id }) => id === element.mediaId);
		return asset?.nested ? canvas : { width: asset?.width ?? canvas.width, height: asset?.height ?? canvas.height };
	};

	const ownPose = ({ element, time }: { element: VisualElement; time: number }): Transform => {
		const { params, animations, duration } = element;
		const clipTime = time - element.startTime;
		const localTime = within(clipTime, 0, duration);
		const transform = resolveTransformAtTime({ baseTransform: buildTransformFromParams({ params }), animations, localTime });
		if (!hasMotion({ params })) return transform;
		if (element.type === "text") {
			return moveText({ element, transform, motion: resolveMotion({ params, localTime, duration }), canvas, localTime });
		}
		const source = sizeOf(element);
		const fit = Math.min(canvas.width / source.width, canvas.height / source.height);
		return moveTransform({
			transform,
			motion: resolveMotion({ params, localTime: clipTime, duration }),
			canvas,
			size: { width: source.width * fit * transform.scaleX, height: source.height * fit * transform.scaleY },
		});
	};

	/** `trail` holds the clips on the way here, so two clips that hang on each other can't go round for ever. */
	const poseAlong = ({ element, time }: { element: VisualElement; time: number }, trail: readonly string[]): Transform => {
		const pose = ownPose({ element, time });
		const by = trail.includes(element.id) ? null : (carrierOf(element)?.(time, [...trail, element.id]) ?? null);
		return by ? carry({ by, pose }) : pose;
	};

	/** Before it starts and after it ends, a clip that others hang on stays where it began or stopped. */
	const linkAlong = ({ pieces, time }: { pieces: readonly VisualElement[]; time: number }, trail: readonly string[]): Transform => {
		const piece = pieces.findLast(({ startTime }) => startTime <= time) ?? pieces[0];
		return poseAlong({ element: piece, time: within(time, piece.startTime, endOf(piece)) }, trail);
	};

	const piecesOf = (link: ClipLink) => linkedClips({ link, clips: pictures }).map(({ element }) => element);

	const carrierOf = (element: TimelineElement) => {
		const known = carriers.get(element.id);
		if (known !== undefined) return known;
		const { parent } = compositingOf(element);
		const back = parent ? invertMatrix(poseMatrix(parent.rest)) : null;
		const pieces = parent && back ? piecesOf(parent.to).filter(({ id }) => id !== element.id) : [];
		const carrier =
			back && pieces.length > 0
				? (time: number, trail: readonly string[]) => multiply(poseMatrix(linkAlong({ pieces, time }, trail)), back)
				: null;
		carriers.set(element.id, carrier);
		return carrier;
	};

	return {
		carriedBy: (element) => {
			const carrier = carrierOf(element);
			return carrier && ((time) => carrier(time, [element.id]));
		},
		poseOf: (at) => poseAlong(at, []),
		poseOfLink: ({ link, time }) => {
			const pieces = piecesOf(link);
			return pieces.length > 0 ? linkAlong({ pieces, time }, []) : null;
		},
	};
}

/** Text turns and grows around the middle of its words, as it is drawn. */
function moveText({
	element,
	transform,
	motion,
	canvas,
	localTime,
}: {
	element: TextElement;
	transform: Transform;
	motion: MotionState;
	canvas: Size;
	localTime: number;
}): Transform {
	const { visualRect } = measureTextElement({ element, canvasHeight: canvas.height, localTime, ctx: getTextMeasurementContext() });
	const { position, scaleX, scaleY, rotate } = transform;
	const turn = (x: number, y: number, degrees: number) => {
		const angle = (degrees * Math.PI) / 180;
		return { x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) };
	};
	const middle = turn((visualRect.left + visualRect.width / 2) * scaleX, (visualRect.top + visualRect.height / 2) * scaleY, rotate);
	const shift = originShift({ motion, size: { width: visualRect.width * scaleX, height: visualRect.height * scaleY }, baseRotation: 0 });
	const [growX, growY] = [motion.scale * motion.scaleX, motion.scale * motion.scaleY];
	const back = turn(-middle.x * growX, -middle.y * growY, motion.rotate);
	return {
		position: {
			x: position.x + middle.x + motion.dx * canvas.width + shift.x + back.x,
			y: position.y + middle.y + motion.dy * canvas.height + shift.y + back.y,
		},
		scaleX: scaleX * growX,
		scaleY: scaleY * growY,
		rotate: rotate + motion.rotate,
	};
}
