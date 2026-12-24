import { expect } from "bun:test";
import type { SceneTracks, TimelineElement } from "@/timeline";

/** Every rule the app counts on, for any scene we build. */
export function expectValid(tracks: SceneTracks) {
	const ids = new Set<string>();
	for (const track of [tracks.main, ...tracks.overlay, ...tracks.audio]) {
		let end = 0;
		for (const item of track.elements as TimelineElement[]) {
			expect(ids.has(item.id)).toBe(false);
			ids.add(item.id);
			expect(item.startTime).toBeGreaterThanOrEqual(end);
			expect(item.duration).toBeGreaterThan(0);
			end = item.startTime + item.duration;
			for (const value of [item.startTime, item.duration, item.trimStart, item.trimEnd]) {
				expect(Number.isInteger(value)).toBe(true);
				expect(value).toBeGreaterThanOrEqual(0);
			}
			if ((item.type === "video" || item.type === "audio") && item.sourceDuration !== undefined) {
				const used = Math.round(item.duration * (item.retime?.rate ?? 1));
				expect(item.trimStart + used + item.trimEnd).toBe(item.sourceDuration);
			}
		}
	}
}
