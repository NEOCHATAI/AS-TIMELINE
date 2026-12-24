// A timeline can be a clip of another one. To the rest of the app such a clip is
// a video like any other; its media just has a timeline in place of a file.

import type { MediaAsset } from "@/media/types";
import type { TCanvasSize } from "@/project/types";
import { calculateTotalDuration, hasMediaId, type SceneTracks, type TimelineElement, type TScene } from "@/timeline";
import { TICKS_PER_SECOND } from "@/wasm";

const PREFIX = "scene:";
const NO_FILE = new File([], "timeline");

export const mediaIdOfScene = (sceneId: string): string => `${PREFIX}${sceneId}`;

/** The timeline inside a clip, if it has one. */
export function sceneInClip(element: TimelineElement): string | null {
	return hasMediaId(element) && element.mediaId.startsWith(PREFIX) ? element.mediaId.slice(PREFIX.length) : null;
}

export function allElements(tracks: SceneTracks): TimelineElement[] {
	return [...tracks.overlay, tracks.main, ...tracks.audio].flatMap((track) => track.elements as TimelineElement[]);
}

/** Whether `sceneId` is, or has somewhere inside it, the timeline `searched`. */
export function hasInside({ scenes, sceneId, searched }: { scenes: readonly TScene[]; sceneId: string; searched: string }): boolean {
	const seen = new Set<string>();
	const look = (id: string): boolean => {
		if (id === searched) return true;
		if (seen.has(id)) return false;
		seen.add(id);
		const scene = scenes.find((candidate) => candidate.id === id);
		return scene !== undefined && allElements(scene.tracks).some((element) => {
			const inner = sceneInClip(element);
			return inner !== null && look(inner);
		});
	};
	return look(sceneId);
}

/** Lists files and timelines together. The list stays the same object until something in it changes. */
export function createMediaList() {
	const known = new WeakMap<SceneTracks, MediaAsset>();
	let last: { files: MediaAsset[]; scenes: TScene[]; canvas: TCanvasSize | undefined; list: MediaAsset[] } | null = null;

	const asMedia = ({ scene, files, canvas }: { scene: TScene; files: ReadonlyMap<string, MediaAsset>; canvas: TCanvasSize }): MediaAsset => {
		const { tracks, name, id, kind } = scene;
		const hasAudio = tracks.audio.some(({ elements }) => elements.length > 0) || allElements(tracks).some((element) => {
			return element.type === "video" && files.get(element.mediaId)?.hasAudio !== false;
		});
		const same = known.get(tracks);
		if (same && same.name === name && same.hasAudio === hasAudio && same.width === canvas.width && same.height === canvas.height) return same;
		const asset: MediaAsset = {
			id: mediaIdOfScene(id),
			name,
			type: "video",
			file: NO_FILE,
			duration: calculateTotalDuration({ tracks }) / TICKS_PER_SECOND,
			width: canvas.width,
			height: canvas.height,
			hasAudio,
			ephemeral: true,
			nested: { sceneId: id, tracks, isMulticam: kind === "multicam" },
		};
		known.set(tracks, asset);
		return asset;
	};

	return ({ files, scenes, canvas }: { files: MediaAsset[]; scenes: TScene[]; canvas: TCanvasSize | undefined }): MediaAsset[] => {
		if (last && last.files === files && last.scenes === scenes && last.canvas === canvas) return last.list;
		const byId = new Map(files.map((file) => [file.id, file]));
		const nested = canvas ? scenes.filter(({ isMain }) => !isMain).map((scene) => asMedia({ scene, files: byId, canvas })) : [];
		const list = nested.length === 0 ? files : [...files, ...nested];
		const isSame = last !== null && last.list.length === list.length && last.list.every((asset, index) => asset === list[index]);
		last = { files, scenes, canvas, list: isSame && last ? last.list : list };
		return last.list;
	};
}
