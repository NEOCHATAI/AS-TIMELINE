// Other editors read one timeline, not timelines inside clips.

import type { MediaAsset } from "@/media/types";
import type { SceneTracks, TimelineTrack } from "@/timeline";
import { allElements } from "./media";
import { breakApart, mapTracks } from "./nest";

/** Far more than any real project, and an end to one that holds itself. */
const MOST_STEPS = 2_000;

/** Puts what is inside compound clips on the timeline itself, all the way down. */
export function flatten({ tracks, assets }: { tracks: SceneTracks; assets: readonly MediaAsset[] }): { tracks: SceneTracks; warnings: string[] } {
	const nested = new Map(assets.flatMap((asset) => (asset.nested ? [[asset.id, asset.nested] as const] : [])));
	const warnings: string[] = [];
	let flat = tracks;
	for (let step = 0; step < MOST_STEPS; step++) {
		const clip = allElements(flat).find((element) => "mediaId" in element && nested.has(element.mediaId ?? ""));
		if (!clip || !("mediaId" in clip)) break;
		const inside = nested.get(clip.mediaId ?? "");
		const track = ([...flat.overlay, flat.main, ...flat.audio] as TimelineTrack[]).find(({ elements }) => (elements as { id: string }[]).some(({ id }) => id === clip.id));
		if (!inside || !track) break;
		try {
			flat = breakApart({ tracks: flat, clip: { trackId: track.id, elementId: clip.id }, inside: inside.tracks, isMulticam: inside.isMulticam }).tracks;
		} catch {
			// Its speed was changed, or only its sound is used: neither can be written as plain clips.
			warnings.push(`"${clip.name}" was left out: a compound clip with a changed speed, or only its sound, has no equal in other editors.`);
			flat = mapTracks(flat, (elements) => elements.filter(({ id }) => id !== clip.id));
		}
	}
	return { tracks: flat, warnings };
}
