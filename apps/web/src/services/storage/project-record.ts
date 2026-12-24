// A project the way it is written to the disk, and back.

import type { TProject } from "@/project/types";
import type { Bookmark, SceneTracks } from "@/timeline";
import { getProjectDurationFromScenes } from "@/timeline/scenes";
import { roundMediaTime } from "@/wasm";
import type { SerializedProject } from "./types";

function normalizeBookmarks({ raw }: { raw: unknown }): Bookmark[] {
	if (!Array.isArray(raw)) return [];
	return raw
		.map((item): Bookmark | null => {
			if (typeof item === "number") {
				return { time: roundMediaTime({ time: item }) };
			}
			const obj = item as Record<string, unknown>;
			if (
				typeof obj !== "object" ||
				obj === null ||
				typeof obj.time !== "number"
			) {
				return null;
			}
			return {
				time: roundMediaTime({ time: obj.time }),
				...(typeof obj.note === "string" && { note: obj.note }),
				...(typeof obj.color === "string" && { color: obj.color }),
				...(typeof obj.duration === "number" && {
					duration: roundMediaTime({ time: obj.duration }),
				}),
			};
		})
		.filter((b): b is Bookmark => b !== null);
}

/** Decoded sound is made again when it is needed. */
const withoutAudioBuffers = (tracks: SceneTracks): SceneTracks => ({
	...tracks,
	audio: tracks.audio.map((track) => ({
		...track,
		elements: track.elements.map((element) => {
			const { buffer: _buffer, ...rest } = element;
			return rest;
		}),
	})),
});

export function toProjectRecord({ project }: { project: TProject }): SerializedProject {
	return {
		metadata: {
			id: project.metadata.id,
			name: project.metadata.name,
			thumbnail: project.metadata.thumbnail,
			duration: project.metadata.duration ?? getProjectDurationFromScenes({ scenes: project.scenes }),
			createdAt: project.metadata.createdAt.toISOString(),
			updatedAt: project.metadata.updatedAt.toISOString(),
		},
		scenes: project.scenes.map((scene) => ({
			...scene,
			tracks: withoutAudioBuffers(scene.tracks),
			createdAt: scene.createdAt.toISOString(),
			updatedAt: scene.updatedAt.toISOString(),
		})),
		currentSceneId: project.currentSceneId,
		settings: project.settings,
		version: project.version,
		timelineViewState: project.timelineViewState,
		...(project.transcripts && { transcripts: project.transcripts }),
	};
}

export function fromProjectRecord({ record }: { record: SerializedProject }): TProject {
	const scenes =
		record.scenes?.map((scene) => ({
			...scene,
			bookmarks: normalizeBookmarks({ raw: scene.bookmarks }),
			createdAt: new Date(scene.createdAt),
			updatedAt: new Date(scene.updatedAt),
		})) ?? [];
	return {
		metadata: {
			id: record.metadata.id,
			name: record.metadata.name,
			thumbnail: record.metadata.thumbnail,
			duration: roundMediaTime({
				time: record.metadata.duration ?? getProjectDurationFromScenes({ scenes }),
			}),
			createdAt: new Date(record.metadata.createdAt),
			updatedAt: new Date(record.metadata.updatedAt),
		},
		scenes,
		currentSceneId: record.currentSceneId || "",
		settings: record.settings,
		version: record.version,
		timelineViewState: record.timelineViewState,
		...(record.transcripts && { transcripts: record.transcripts }),
	};
}
