// Remembers what the missing files of an imported timeline were called, so
// they can still be linked days later. Without it (another computer) the names
// of the clips themselves are used.

import type { SceneTracks } from "@/timeline";
import type { OfflineMedia } from "../build-scene";
import type { ExchangeMediaKind } from "../types";

const keyFor = (projectId: string) => `as-timeline:offline-media:${projectId}`;

const KINDS: ExchangeMediaKind[] = ["video", "audio", "image"];

export function readOffline(projectId: string): OfflineMedia[] {
	try {
		const stored: unknown = JSON.parse(localStorage.getItem(keyFor(projectId)) ?? "[]");
		return Array.isArray(stored)
			? stored.filter(
					(item): item is OfflineMedia =>
						typeof item?.name === "string" &&
						typeof item.placeholderId === "string" &&
						KINDS.includes(item.kind),
				)
			: [];
	} catch {
		return [];
	}
}

export function rememberOffline({
	projectId,
	offline,
}: {
	projectId: string;
	offline: OfflineMedia[];
}): void {
	try {
		if (offline.length > 0) localStorage.setItem(keyFor(projectId), JSON.stringify(offline));
		else localStorage.removeItem(keyFor(projectId));
	} catch {
		// Full or blocked storage: the clip names are enough to find most files.
	}
}

/** Every file the tracks ask for that the project doesn't have. */
export function findOffline({
	tracks,
	knownIds,
	remembered,
}: {
	tracks: SceneTracks[];
	knownIds: Set<string>;
	remembered: OfflineMedia[];
}): OfflineMedia[] {
	const missing = new Map<string, OfflineMedia>();
	for (const { main, overlay, audio } of tracks) {
		for (const track of [main, ...overlay, ...audio]) {
			for (const element of track.elements) {
				if (!("mediaId" in element) || !element.mediaId) continue;
				const { mediaId } = element;
				if (knownIds.has(mediaId) || missing.has(mediaId)) continue;
				missing.set(
					mediaId,
					remembered.find(({ placeholderId }) => placeholderId === mediaId) ?? {
						id: mediaId,
						placeholderId: mediaId,
						name: element.name,
						kind: element.type,
						duration: "sourceDuration" in element ? element.sourceDuration : undefined,
					},
				);
			}
		}
	}
	return [...missing.values()];
}
