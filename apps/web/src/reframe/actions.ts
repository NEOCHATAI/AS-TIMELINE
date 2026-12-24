// Turning a timeline into another shape, as the panel and the AI agent use it.

import { pictureTracks } from "@/compositing/clips";
import type { EditorCore } from "@/core";
import type { Size } from "@/follow/place";
import { useFollowStore } from "@/follow/follow-store";
import type { Running } from "@/grading/read-frames";
import { allElements, sceneInClip } from "@/nested/media";
import { freeName } from "@/nested/nest";
import { getTextMeasurementContext, measureTextElement } from "@/text/measure-element";
import type { ImageElement, SceneTracks, TScene } from "@/timeline";
import { TICKS_PER_SECOND } from "@/wasm";
import { copyTimeline } from "./copy-timeline";
import type { Rect } from "./geometry";
import { lookAtPicture, lookAtVideo } from "./look-at-clip";
import { clipsToLookAt, type FilmedClip, type PictureOf, planReframe, type ReframeReport, type Sight } from "./plan";
import { AddReframedCommand } from "./reframe-command";
import { canvasFor, isSameShape, type ReframeShape, safeAreaOf } from "./shapes";
import type { MeasureTitle } from "./titles";

export interface ReframeResult extends ReframeReport {
	/** The new timeline, which is on screen now. */
	sceneId: string;
	name: string;
	canvas: Size;
	/** Clips that couldn't be looked at. They show the middle of their picture. */
	unread: string[];
}

/** Trying another shape right after shouldn't mean looking at everything again. */
const sights = new Map<string, Sight>();
const KEEP_SIGHTS = 400;

/** Halfway, so a title that flies in is measured where it stays. */
const measureTitle: MeasureTitle = ({ element, canvasHeight }) =>
	measureTextElement({ element, canvasHeight, localTime: Math.round(element.duration / 2), ctx: getTextMeasurementContext() }).visualRect;

/**
 * Makes a copy of the timeline on screen in another shape. Clips fill the new
 * picture and follow what matters in them, titles go inside the safe area. The
 * original stays as it is. One step to undo.
 */
export async function reframeTimeline({ editor, shape, signal, onProgress }: { editor: EditorCore; shape: ReframeShape } & Running): Promise<ReframeResult> {
	const from = editor.project.getActive().settings.canvasSize;
	const to = canvasFor({ shape, from });
	if (isSameShape(from, to)) throw new Error(`This timeline is ${shape} already.`);
	const sceneId = editor.scenes.getActiveScene().id;
	const inside = scenesIn({ scenes: editor.scenes.getScenes(), sceneId });
	if (!inside.some(({ tracks }) => pictureTracks(tracks).some(({ elements }) => elements.length > 0))) throw new Error("There is nothing on this timeline to reframe yet.");

	const contents = new Map<string, Rect>();
	const pictureOf = pictureReader({ editor, canvas: from, contents });
	const { found, unread } = await lookAtScenes({ editor, scenes: inside, canvas: from, pictureOf, contents, signal, onProgress });
	signal?.throwIfAborted();

	// It may have been edited while the clips were looked at.
	const scenes = editor.scenes.getScenes();
	const reports: ReframeReport[] = [];
	const suffix = (scene: TScene) => `${scene.name} ${shape}`;
	const copied = copyTimeline({
		scenes,
		sceneId,
		nameOf: (scene) => (scenes.some(({ name }) => name === suffix(scene)) ? freeName({ scenes, base: suffix(scene) }) : suffix(scene)),
		change: ({ tracks }) => {
			const planned = planReframe({ tracks, from, to, safe: safeAreaOf(to), pictureOf, sights: found, measure: measureTitle });
			reports.push(planned.report);
			return planned.tracks;
		},
	});
	editor.command.execute({ command: new AddReframedCommand({ ...copied, canvas: to }), ripple: false });
	const total = (key: keyof ReframeReport) => reports.reduce((sum, report) => sum + report[key], 0);
	return { sceneId: copied.scene.id, name: copied.scene.name, canvas: to, pictures: total("pictures"), moving: total("moving"), titles: total("titles"), unread };
}

/** A timeline and all the timelines in its clips. */
function scenesIn({ scenes, sceneId }: { scenes: readonly TScene[]; sceneId: string }): TScene[] {
	const found = new Map<string, TScene>();
	const add = (id: string) => {
		const scene = scenes.find((candidate) => candidate.id === id);
		if (!scene || found.has(id)) return;
		found.set(id, scene);
		for (const element of allElements(scene.tracks)) {
			const inner = sceneInClip(element);
			if (inner) add(inner);
		}
	};
	add(sceneId);
	return [...found.values()];
}

function pictureReader({ editor, canvas, contents }: { editor: EditorCore; canvas: Size; contents: ReadonlyMap<string, Rect> }): PictureOf {
	const assets = new Map(editor.media.getAssets().map((asset) => [asset.id, asset]));
	return ({ mediaId }) => {
		const asset = assets.get(mediaId);
		if (asset?.nested) return { ...canvas, isTimeline: true };
		return asset ? { width: asset.width ?? canvas.width, height: asset.height ?? canvas.height, content: contents.get(mediaId) } : null;
	};
}

async function lookAtScenes({
	editor,
	scenes,
	canvas,
	pictureOf,
	contents,
	signal,
	onProgress,
}: {
	editor: EditorCore;
	scenes: readonly TScene[];
	canvas: Size;
	pictureOf: PictureOf;
	/** Filled in here: what see-through pictures have in them. */
	contents: Map<string, Rect>;
} & Running): Promise<{ found: Map<string, Sight>; unread: string[] }> {
	const assets = new Map(editor.media.getAssets().map((asset) => [asset.id, asset]));
	const { fps } = editor.project.getActive().settings;
	const frame = (TICKS_PER_SECOND * fps.denominator) / fps.numerator;
	const targets = useFollowStore.getState().targets;
	const found = new Map<string, Sight>();
	const unread: string[] = [];

	const pictures = scenes.flatMap(({ tracks }) => filmedClips(tracks)).filter((clip): clip is ImageElement => clip.type === "image");
	for (const clip of pictures) {
		const file = assets.get(clip.mediaId)?.file;
		try {
			if (!file) throw new Error("This picture's file is missing.");
			const { sight, content } = await lookAtPicture({ clip, file });
			found.set(clip.id, sight);
			if (content) contents.set(clip.mediaId, content);
		} catch (error) {
			passOn({ error, signal });
			unread.push(clip.name);
		}
		signal?.throwIfAborted();
	}

	const videos = scenes.flatMap(({ tracks }) => clipsToLookAt({ tracks, canvas, pictureOf })).filter((clip) => clip.type === "video");
	const total = videos.reduce((sum, { duration }) => sum + duration, 0);
	let done = 0;
	for (const clip of videos) {
		const asset = assets.get(clip.mediaId);
		const target = targets[clip.id]?.mediaId === clip.mediaId ? targets[clip.id] : undefined;
		const key = target ? null : JSON.stringify([clip.mediaId, clip.trimStart, clip.trimEnd, clip.duration, clip.retime, clip.cutout, asset?.mattes?.length, frame]);
		try {
			const known = key === null ? undefined : sights.get(key);
			if (!known && !asset?.file) throw new Error("This clip's file is missing.");
			const sight = known ?? (asset && (await lookAtVideo({ clip, asset, target, frame, signal, onProgress: (share) => onProgress?.((done + share * clip.duration) / total) })));
			if (sight) {
				found.set(clip.id, sight);
				if (key !== null) keep({ key, sight });
			}
		} catch (error) {
			passOn({ error, signal });
			unread.push(clip.name);
		}
		done += clip.duration;
		onProgress?.(done / total);
	}
	return { found, unread };
}

const filmedClips = (tracks: SceneTracks): FilmedClip[] => allElements(tracks).filter((element): element is FilmedClip => element.type === "video" || element.type === "image");

/** A file that can't be read is no reason to stop, but being told to stop is. */
function passOn({ error, signal }: { error: unknown; signal?: AbortSignal }): void {
	if (signal?.aborted) throw error;
}

function keep({ key, sight }: { key: string; sight: Sight }): void {
	sights.delete(key);
	sights.set(key, sight);
	if (sights.size > KEEP_SIGHTS) sights.delete(sights.keys().next().value as string);
}
