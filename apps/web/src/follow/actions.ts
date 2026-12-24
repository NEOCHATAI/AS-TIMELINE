// Steadying and following, as the panel and the AI agent use them.

import { buildEffectParamPath } from "@/animation/effect-param-channel";
import { pictureTracks } from "@/compositing/clips";
import { carry, invertMatrix } from "@/compositing/pose";
import { createRig } from "@/compositing/rig";
import type { EditorCore } from "@/core";
import { buildDefaultEffectInstance } from "@/effects";
import type { MediaAsset } from "@/media/types";
import { buildTransformFromParams, type Transform } from "@/rendering";
import { resolveTransformAtTime } from "@/rendering/animation-values";
import { footageLength, getFileTimeAtClipTime } from "@/retime";
import type { ClipStabilizer, TimelineElement, VideoElement, VisualElement } from "@/timeline";
import { analyzeCamera, type CameraPath, solveStabilization } from "@/tracking/stabilize";
import { trackTarget } from "@/tracking/track-target";
import type { FractionBox } from "@/tracking/types";
import { TICKS_PER_SECOND } from "@/wasm";
import type { FollowedTarget } from "./follow-store";
import type { Size } from "./place";
import { type BakedSetting, bakeSettings, type FollowedClip, momentAt, type TargetMoment, targetPath } from "./target-path";

export interface ClipRef {
	editor: EditorCore;
	trackId: string;
	clip: VideoElement;
}

interface Running {
	signal?: AbortSignal;
	onProgress?: (share: number) => void;
}

/** Looked at a little past both ends, so small trims don't need another look. */
const HANDLE_SECONDS = 1;
const paths = new Map<string, CameraPath>();
const KEEP_PATHS = 12;

function videoOf({ editor, clip }: Pick<ClipRef, "editor" | "clip">): MediaAsset & { file: File } {
	const asset = editor.media.getAssets().find(({ id }) => id === clip.mediaId);
	if (asset?.nested) throw new Error("Open the compound clip and pick a clip inside it.");
	if (!asset?.file || asset.type !== "video") throw new Error("This clip's file is missing.");
	return asset as MediaAsset & { file: File };
}

/** The part of the file a clip shows, in seconds. */
export function shownStretch(clip: VideoElement): { from: number; to: number } {
	const ends = [0, clip.duration].map((clipTime) => getFileTimeAtClipTime({ footage: clip, clipTime }) / TICKS_PER_SECOND);
	return { from: Math.max(0, Math.min(...ends)), to: Math.max(...ends) };
}

/** Whether a clip now shows footage that wasn't looked at when it was steadied. */
export function needsNewLook(clip: VideoElement): boolean {
	if (!clip.stabilizer) return false;
	const { from, to } = shownStretch(clip);
	return from < clip.stabilizer.from - 0.05 || to > clip.stabilizer.to + 0.05;
}

/** Long jobs end after more editing: by then the clip may be on another track, or gone. */
export function currentClip({ editor, clipId }: { editor: EditorCore; clipId: string }): { trackId: string; clip: TimelineElement } {
	const { overlay, main, audio } = editor.scenes.getActiveScene().tracks;
	for (const track of [...overlay, main, ...audio]) {
		const clip = track.elements.find(({ id }) => id === clipId);
		if (clip) return { trackId: track.id, clip };
	}
	throw new Error("The clip isn't on this timeline any more.");
}

export async function steadyClip({
	editor,
	clip,
	mode,
	smoothness,
	maxZoom,
	signal,
	onProgress,
}: Pick<ClipRef, "editor" | "clip"> & Pick<ClipStabilizer, "mode" | "smoothness" | "maxZoom"> & Running): Promise<ClipStabilizer> {
	const { file } = videoOf({ editor, clip });
	const shown = shownStretch(clip);
	const reuse = clip.stabilizer && !needsNewLook(clip) ? clip.stabilizer : null;
	const from = reuse?.from ?? Math.max(0, shown.from - HANDLE_SECONDS);
	const to = reuse?.to ?? Math.min(footageLength(clip) / TICKS_PER_SECOND, shown.to + HANDLE_SECONDS);
	const key = `${clip.mediaId}:${from.toFixed(3)}:${to.toFixed(3)}`;
	const path = paths.get(key) ?? (await analyzeCamera({ file, start: from, end: to, signal, onProgress }));
	signal?.throwIfAborted();
	paths.delete(key);
	paths.set(key, path);
	if (paths.size > KEEP_PATHS) paths.delete(paths.keys().next().value as string);
	const solved = solveStabilization({ path, mode, smoothness: smoothness / 100, maxZoom: 1 + maxZoom / 100 });
	const stabilizer: ClipStabilizer = { mode, smoothness, maxZoom, from, to, solved };
	saveClip({ editor, trackId: currentClip({ editor, clipId: clip.id }).trackId, clipId: clip.id, patch: { stabilizer } });
	return stabilizer;
}

export function stopSteadying({ editor, trackId, clip }: ClipRef): void {
	saveClip({ editor, trackId, clipId: clip.id, patch: { stabilizer: undefined } });
}

function saveClip({ editor, trackId, clipId, patch }: { editor: EditorCore; trackId: string; clipId: string; patch: Partial<TimelineElement> }): void {
	editor.timeline.updateElements({ updates: [{ trackId, elementId: clipId, patch }] });
}

/** Follows what is in the box, from the moment it was drawn at both ways. */
export async function followTarget({
	editor,
	clip,
	box,
	localTime,
	signal,
	onProgress,
}: Pick<ClipRef, "editor" | "clip"> & { box: FractionBox; localTime: number } & Running): Promise<FollowedTarget> {
	const { file } = videoOf({ editor, clip });
	const { from, to } = shownStretch(clip);
	const anchorTime = getFileTimeAtClipTime({ footage: clip, clipTime: localTime }) / TICKS_PER_SECOND;
	const track = await trackTarget({ file, start: from, end: to, anchorTime, box, signal, onProgress });
	if (track.samples.length < 2) throw new Error("There's nothing in that box that can be followed. Pick something with more contrast.");
	return { mediaId: clip.mediaId, box, track };
}

export const canvasSize = (editor: EditorCore): Size => editor.project.getActive().settings.canvasSize;

export function followedClip({ editor, clip, target }: Pick<ClipRef, "editor" | "clip"> & { target: FollowedTarget }): FollowedClip {
	const { width, height } = videoOf({ editor, clip });
	const canvas = canvasSize(editor);
	return { clip, track: target.track, canvas, picture: { width: width ?? canvas.width, height: height ?? canvas.height }, carriedBy: rigFor(editor).carriedBy(clip) };
}

const rigFor = (editor: EditorCore) =>
	createRig({ tracks: pictureTracks(editor.scenes.getActiveScene().tracks), canvas: canvasSize(editor), mediaAssets: editor.media.getAssets() });

/**
 * Between a clip's own settings and its place on the canvas, for one that may
 * move with another clip. `time` counts on the timeline.
 */
function placesOf({ editor, element }: { editor: EditorCore; element: VisualElement }) {
	const carriedBy = rigFor(editor).carriedBy(element);
	return {
		onCanvas: ({ pose, time }: { pose: Transform; time: number }): Transform => {
			const by = carriedBy?.(time);
			return by ? carry({ by, pose }) : pose;
		},
		asOwn: ({ pose, time }: { pose: Transform; time: number }): Transform => {
			const by = carriedBy?.(time);
			const back = by && invertMatrix(by);
			return back ? carry({ by: back, pose }) : pose;
		},
	};
}

const PIXEL = 1 / 3;

/** Makes another clip move with the target. It keeps the place it has beside the target at `time`, or goes on top of it. */
export function attachToTarget({
	editor,
	trackId,
	clip,
	target,
	rider,
	time,
	isOnTop = false,
	withSize = true,
	withTurn = true,
}: ClipRef & {
	target: FollowedTarget;
	rider: { trackId: string; element: VisualElement };
	/** Ticks on the timeline. */
	time: number;
	isOnTop?: boolean;
	withSize?: boolean;
	withTurn?: boolean;
}): void {
	const { element } = rider;
	if (element.id === clip.id && rider.trackId === trackId) throw new Error("A clip can't follow itself.");
	const end = element.startTime + element.duration;
	const path = targetPath(followedClip({ editor, clip, target }));
	const during = path.filter((moment) => moment.time >= element.startTime && moment.time <= end);
	if (during.length < 2) throw new Error("The two clips don't overlap in time.");

	const start = momentAt({ path, time: Math.min(end, Math.max(element.startTime, time)) }) as TargetMoment;
	const places = placesOf({ editor, element });
	const placed = places.onCanvas({
		time: start.time,
		pose: resolveTransformAtTime({
			baseTransform: buildTransformFromParams({ params: element.params }),
			animations: element.animations,
			localTime: start.time - element.startTime,
		}),
	});
	const offset = isOnTop ? { x: 0, y: 0 } : { x: placed.position.x - start.at.x, y: placed.position.y - start.at.y };
	const moments = during.map((moment) => {
		const size = withSize ? (moment.scale * moment.zoom) / (start.scale * start.zoom) : 1;
		const turn = withTurn ? moment.rotation - start.rotation : 0;
		const angle = (turn * Math.PI) / 180;
		const pose = places.asOwn({
			time: moment.time,
			pose: {
				position: {
					x: moment.at.x + size * (offset.x * Math.cos(angle) - offset.y * Math.sin(angle)),
					y: moment.at.y + size * (offset.x * Math.sin(angle) + offset.y * Math.cos(angle)),
				},
				scaleX: size * placed.scaleX,
				scaleY: size * placed.scaleY,
				rotate: placed.rotate + turn,
			},
		});
		return { time: moment.time - element.startTime, pose };
	});
	const values = (read: (moment: (typeof moments)[number]) => number) => moments.map((moment) => ({ time: moment.time, value: read(moment) }));
	const settings: BakedSetting[] = [
		{ propertyPath: "transform.positionX", points: values(({ pose }) => pose.position.x), tolerance: PIXEL },
		{ propertyPath: "transform.positionY", points: values(({ pose }) => pose.position.y), tolerance: PIXEL },
	];
	if (withSize) {
		settings.push(
			{ propertyPath: "transform.scaleX", points: values(({ pose }) => pose.scaleX), tolerance: 0.003 * Math.abs(placed.scaleX) },
			{ propertyPath: "transform.scaleY", points: values(({ pose }) => pose.scaleY), tolerance: 0.003 * Math.abs(placed.scaleY) },
		);
	}
	if (withTurn) settings.push({ propertyPath: "transform.rotate", points: values(({ pose }) => pose.rotate), tolerance: 0.15 });
	const { animations, still } = bakeSettings({ animations: element.animations, settings });
	saveClip({ editor, trackId: rider.trackId, clipId: element.id, patch: { animations, params: { ...element.params, ...still } } });
}

/** Blurs, pixelates or blacks out the target for as long as it is in the picture. */
export function hideTarget({
	editor,
	trackId,
	clip,
	target,
	look,
}: ClipRef & { target: FollowedTarget; look: "blur" | "pixels" | "black" }): { effectId: string } {
	const followed = followedClip({ editor, clip, target });
	const path = targetPath(followed);
	if (path.length === 0) throw new Error("The target isn't in this part of the clip.");
	const effect = buildDefaultEffectInstance({ effectType: "hide-area" });
	// A little larger than the box, so nothing shows at the edges.
	const [width, height] = [target.box.width * 118, target.box.height * 118];
	const setting = (key: string, tolerance: number, read: (moment: TargetMoment) => number): BakedSetting => ({
		propertyPath: buildEffectParamPath({ effectId: effect.id, paramKey: key }),
		points: path.map((moment) => ({ time: moment.time - clip.startTime, value: read(moment) })),
		tolerance,
	});
	const { animations, still } = bakeSettings({
		animations: clip.animations,
		settings: [
			setting("x", 0.05, ({ picture }) => picture.x * 100),
			setting("y", 0.05, ({ picture }) => picture.y * 100),
			setting("width", 0.15, ({ picture }) => width * picture.scale),
			setting("height", 0.15, ({ picture }) => height * picture.scale),
			setting("turn", 0.3, ({ picture }) => picture.rotation),
		],
	});
	const plain = Object.fromEntries(Object.entries(still).map(([path, value]) => [path.split(".").at(-1) as string, value]));
	saveClip({
		editor,
		trackId,
		clipId: clip.id,
		patch: {
			animations,
			effects: [...(clip.effects ?? []), { ...effect, params: { ...effect.params, look, width, height, ...plain } }],
		},
	});
	return { effectId: effect.id };
}

/** Moves the picture so the target stays in the middle, as far as the picture reaches. */
export function centreTarget({ editor, trackId, clip, target }: ClipRef & { target: FollowedTarget }): void {
	const followed = followedClip({ editor, clip, target });
	const { canvas, picture } = followed;
	const fit = Math.min(canvas.width / picture.width, canvas.height / picture.height);
	const path = targetPath(followed);
	const places = placesOf({ editor, element: clip });
	const placedAt = (localTime: number) =>
		places.onCanvas({
			time: clip.startTime + localTime,
			pose: resolveTransformAtTime({
				baseTransform: buildTransformFromParams({ params: clip.params }),
				animations: clip.animations,
				localTime,
			}),
		});
	const moments = path.map((moment) => {
		const localTime = moment.time - clip.startTime;
		const placed = placedAt(localTime);
		const { position, scaleX, scaleY } = placed;
		// Never further than the picture's own edge.
		const spare = (size: number, room: number, scale: number) => Math.max(0, (size * fit * Math.abs(scale) - room) / 2);
		const within = (value: number, most: number) => Math.min(most, Math.max(-most, value));
		const centred = {
			x: within(position.x - moment.at.x, spare(picture.width, canvas.width, scaleX)),
			y: within(position.y - moment.at.y, spare(picture.height, canvas.height, scaleY)),
		};
		return { time: localTime, ...places.asOwn({ time: moment.time, pose: { ...placed, position: centred } }).position };
	});
	const { animations, still } = bakeSettings({
		animations: clip.animations,
		settings: [
			{ propertyPath: "transform.positionX", points: moments.map(({ time, x }) => ({ time, value: x })), tolerance: PIXEL },
			{ propertyPath: "transform.positionY", points: moments.map(({ time, y }) => ({ time, value: y })), tolerance: PIXEL },
		],
	});
	saveClip({ editor, trackId, clipId: clip.id, patch: { animations, params: { ...clip.params, ...still } } });
}
