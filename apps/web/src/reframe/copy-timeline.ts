// A second copy of a timeline: nothing in it is shared with the first, so
// changing one never changes the other.

import { compositingOf } from "@/compositing/types";
import { mediaIdOfScene, sceneInClip } from "@/nested/media";
import { mapTracks } from "@/nested/nest";
import type { SceneTracks, TimelineElement, TimelineTrack, TScene } from "@/timeline";
import { generateUUID } from "@/utils/id";

export interface CopiedScenes {
	/** The copy of the timeline that was asked for. */
	scene: TScene;
	/** Copies of the timelines inside its clips. */
	inner: TScene[];
}

/** Copies a timeline and every timeline in it. `change` gets each one's tracks before they get new ids. */
export function copyTimeline({
	scenes,
	sceneId,
	nameOf,
	change,
}: {
	scenes: readonly TScene[];
	sceneId: string;
	nameOf: (scene: TScene) => string;
	change: (scene: TScene) => SceneTracks;
}): CopiedScenes {
	const copies = new Map<string, { scene: TScene; tracks: ReadonlyMap<string, string> } | null>();

	const copy = (id: string) => {
		const known = copies.get(id);
		if (known !== undefined) return known;
		// Set first: a timeline can't be inside itself, but a damaged project might say so.
		copies.set(id, null);
		const scene = scenes.find((candidate) => candidate.id === id);
		if (!scene) return null;
		const changed = change(scene);
		const ids = newIds(changed);
		const fresh = (value: string) => ids.get(value) ?? value;
		const rewrite = (element: TimelineElement): TimelineElement => {
			const inside = sceneInClip(element);
			const inner = inside === null ? null : copy(inside);
			const { parent, matte } = compositingOf(element);
			return {
				...element,
				id: fresh(element.id),
				...(element.linkId !== undefined && { linkId: fresh(element.linkId) }),
				...(inner && { mediaId: mediaIdOfScene(inner.scene.id) }),
				...(inner && "angle" in element && element.angle !== undefined && { angle: inner.tracks.get(element.angle) ?? element.angle }),
				...(parent && { parent: { ...parent, to: { ...parent.to, id: fresh(parent.to.id) } } }),
				...(matte?.from && { matte: { ...matte, from: { ...matte.from, id: fresh(matte.from.id) } } }),
			} as TimelineElement;
		};
		const rewritten = mapTracks(changed, (elements) => elements.map(rewrite));
		const renamed = <TTrack extends TimelineTrack>(track: TTrack): TTrack => ({ ...track, id: fresh(track.id) });
		const now = new Date();
		const result = {
			scene: {
				...scene,
				id: generateUUID(),
				name: nameOf(scene),
				isMain: false,
				tracks: { ...rewritten, overlay: rewritten.overlay.map(renamed), main: renamed(rewritten.main), audio: rewritten.audio.map(renamed) },
				bookmarks: scene.bookmarks.map((bookmark) => ({ ...bookmark })),
				createdAt: now,
				updatedAt: now,
			},
			tracks: ids,
		};
		copies.set(id, result);
		return result;
	};

	const main = copy(sceneId);
	if (!main) throw new Error("This timeline isn't in the project any more.");
	return { scene: main.scene, inner: [...copies.values()].flatMap((entry) => (entry && entry !== main ? [entry.scene] : [])) };
}

function newIds(tracks: SceneTracks): Map<string, string> {
	const all: TimelineTrack[] = [...tracks.overlay, tracks.main, ...tracks.audio];
	const elements = all.flatMap((track) => track.elements as TimelineElement[]);
	const old = [...all.map(({ id }) => id), ...elements.flatMap(({ id, linkId }) => (linkId === undefined ? [id] : [id, linkId]))];
	return new Map(old.map((id) => [id, generateUUID()]));
}
