// Decides which clips of a title share a track. Later clips are drawn on top, so a
// clip has to end up above every earlier clip it is on screen with.

import type { TitleClip } from "./types";

export interface Lane {
	type: TitleClip["type"];
	clips: TitleClip[];
}

const overlaps = (a: TitleClip, b: TitleClip) => a.start < b.start + b.duration - 1e-6 && b.start < a.start + a.duration - 1e-6;

/** Bottom track first. */
export function assignLanes({ clips }: { clips: readonly TitleClip[] }): Lane[] {
	const lanes: Lane[] = [];
	for (const clip of clips) {
		const lowest = lanes.findLastIndex((lane) => lane.clips.some((other) => overlaps(clip, other))) + 1;
		const lane = lanes.find((candidate, index) => index >= lowest && candidate.type === clip.type);
		if (lane) lane.clips.push(clip);
		else lanes.push({ type: clip.type, clips: [clip] });
	}
	return lanes;
}
