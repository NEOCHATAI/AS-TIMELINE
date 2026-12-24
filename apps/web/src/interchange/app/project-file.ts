// Whole projects as .astimeline files: out of storage, and back into it.

import { EditorCore } from "@/core";
import type { MediaAsset } from "@/media/types";
import { findCatalogEntry, loadPacks } from "@/packs";
import { storageService } from "@/services/storage/service";
import { CURRENT_PROJECT_VERSION, migrations } from "@/services/storage/migrations";
import type { SerializedProject } from "@/services/storage/types";
import type { SceneTracks, TimelineElement } from "@/timeline";
import { generateUUID } from "@/utils/id";
import {
	PACKAGE_EXTENSION,
	readProjectPackage,
	writeProjectPackage,
	type PackageLook,
} from "../package/project-package";
import type { ByteSink } from "../package/zip-writer";
import { ExchangeError } from "../types";
import { plural, Warnings } from "../warnings";
import { mediaIdsIn } from "./export-project";
import { saveFile, type SavedFile } from "./save-file";

const everyElement = ({ main, overlay, audio }: SceneTracks) =>
	[main, ...overlay, ...audio].flatMap(({ elements }) => elements as TimelineElement[]);

/** Effects and transitions from packs the person added themselves. */
function usedLooks(tracks: SceneTracks[]): PackageLook[] {
	const types = new Set<string>();
	for (const element of tracks.flatMap(everyElement)) {
		if (element.type === "effect") types.add(element.effectType);
		if ("effects" in element) for (const { type } of element.effects ?? []) types.add(type);
		for (const transition of [element.transitionIn, element.transitionOut]) {
			if (transition) types.add(transition.type);
		}
	}
	return [...types].flatMap((type) => {
		const entry = findCatalogEntry(type);
		return entry?.origin === "imported" ? [{ type, name: entry.name, source: entry.source ?? "" }] : [];
	});
}

/** Writes the open project and the media it uses to any destination. */
export async function writeOpenProject({
	sink,
	onProgress,
	signal,
}: {
	sink: ByteSink;
	onProgress?: (share: number) => void;
	signal?: AbortSignal;
}): Promise<void> {
	const editor = EditorCore.getInstance();
	const project = editor.project.getActive();
	const scenes = editor.scenes.getScenes();
	const ids = new Set(scenes.flatMap(({ tracks }) => [...mediaIdsIn(tracks)]));
	await writeProjectPackage({
		sink,
		project: { ...project, scenes },
		media: editor.media
			.getAssets()
			.filter(({ id, nested }) => ids.has(id) && !nested)
			.map(({ file, id, name, type, width, height, duration, thumbnailUrl, credit, mattes }) => ({
				mattes,
				info: { id, name, type, width, height, duration, thumbnailUrl, credit, lastModified: file.lastModified },
				file,
			})),
		looks: usedLooks(scenes.map(({ tracks }) => tracks)),
		onProgress: ({ doneBytes, totalBytes }) => onProgress?.(totalBytes ? doneBytes / totalBytes : 1),
		signal,
	});
}

/** Null when the person changes their mind about where to save. */
export const saveProjectFile = ({
	onProgress,
	signal,
}: {
	onProgress?: (share: number) => void;
	signal?: AbortSignal;
} = {}): Promise<SavedFile | null> =>
	saveFile({
		name: EditorCore.getInstance().project.getActive().metadata.name,
		extension: PACKAGE_EXTENSION,
		write: (sink) => writeOpenProject({ sink, onProgress, signal }),
	});

type ProjectRecord = Parameters<(typeof migrations)[number]["run"]>[0]["project"];

/** Brings a project saved by an older version up to date, as storage does. */
async function migrate({ project, projectId }: { project: ProjectRecord; projectId: string }): Promise<ProjectRecord> {
	let current = project;
	const version = () => (typeof current.version === "number" ? current.version : 1);
	if (version() > CURRENT_PROJECT_VERSION) {
		throw new ExchangeError("This project was saved by a newer version of AS: TIMELINE. Update the app to open it.");
	}
	for (const migration of [...migrations].sort((a, b) => a.from - b.from)) {
		if (migration.from !== version()) continue;
		const result = await migration.run({ projectId, project: current });
		if (result.skipped) break;
		current = result.project;
	}
	if (version() !== CURRENT_PROJECT_VERSION) throw new ExchangeError("The project inside this file is damaged.");
	return current;
}

const isTracks = (value: unknown): value is SceneTracks => {
	const tracks = value as Partial<SceneTracks> | null;
	return (
		Array.isArray(tracks?.main?.elements) &&
		Array.isArray(tracks.overlay) &&
		Array.isArray(tracks.audio) &&
		[...tracks.overlay, ...tracks.audio].every((track) => Array.isArray(track?.elements))
	);
};

const SOUND_HOSTS = /^https:\/\/(?:[\w-]+\.)*freesound\.org\//;

/** A project from someone else must not make the app contact other places. */
function dropUnknownSounds({ tracks, warnings }: { tracks: SceneTracks; warnings: Warnings }): SceneTracks {
	return {
		...tracks,
		audio: tracks.audio.map((track) => ({
			...track,
			elements: track.elements.filter((element) => {
				if (element.sourceType !== "library" || SOUND_HOSTS.test(element.sourceUrl)) return true;
				warnings.count({
					key: "unknown-sound",
					describe: ({ count }) =>
						`${plural(count, "online sound")} ${count === 1 ? "was" : "were"} left out: ${count === 1 ? "it comes" : "they come"} from a site this app doesn't use.`,
				});
				return false;
			}),
		})),
	};
}

const validDate = (value: unknown) => {
	const date = new Date(typeof value === "string" ? value : Number.NaN);
	return Number.isNaN(date.getTime()) ? new Date() : date;
};

const isPicture = (value: unknown): value is string =>
	typeof value === "string" && /^data:image\/(?:png|jpeg|webp);/.test(value);

export interface OpenedProject {
	projectId: string;
	name: string;
	warnings: string[];
}

/** Adds a project file to the library as a new project. Open it with editorHref. */
export async function importProjectFile({
	file,
	onProgress,
}: {
	file: File;
	onProgress?: (share: number) => void;
}): Promise<OpenedProject> {
	const warnings = new Warnings();
	const contents = await readProjectPackage({ file, warnings });
	const total = contents.media.reduce((sum, { file: { size }, mattes = [] }) => sum + size + mattes.reduce((all, { file: film }) => all + film.size, 0), 0);
	const { canStore } = await storageService.canStoreFile({ size: total });
	if (!canStore) throw new ExchangeError("There isn't enough free space for this project's media.");

	const projectId = generateUUID();
	const migrated = (await migrate({
		projectId,
		project: contents.project as ProjectRecord,
	})) as unknown as SerializedProject;
	const { scenes, settings, metadata } = migrated;
	const { fps, canvasSize } = settings ?? {};
	const isUsable =
		Array.isArray(scenes) &&
		scenes.length > 0 &&
		scenes.every(({ tracks }) => isTracks(tracks)) &&
		[fps?.numerator, fps?.denominator, canvasSize?.width, canvasSize?.height].every(
			(value) => typeof value === "number" && value > 0,
		);
	if (!isUsable) throw new ExchangeError("The project inside this file is damaged.");

	const name = typeof metadata?.name === "string" && metadata.name ? metadata.name : file.name;
	let done = 0;
	try {
		for (const { info, file: mediaFile, mattes } of contents.media) {
			const mediaAsset: MediaAsset = { ...info, file: mediaFile, mattes };
			await storageService.saveMediaAsset({ projectId, mediaAsset });
			done += mediaFile.size;
			onProgress?.(total ? done / total : 1);
		}
		await storageService.saveProject({
			project: {
				...migrated,
				metadata: {
					id: projectId,
					name,
					thumbnail: isPicture(metadata?.thumbnail) ? metadata.thumbnail : undefined,
					duration: metadata?.duration,
					createdAt: validDate(metadata?.createdAt),
					updatedAt: new Date(),
				},
				scenes: scenes.map((scene) => ({
					...scene,
					tracks: dropUnknownSounds({ tracks: scene.tracks, warnings }),
					createdAt: validDate(scene.createdAt),
					updatedAt: validDate(scene.updatedAt),
				})),
			},
		});
	} catch (error) {
		await storageService.deleteProjectMedia({ projectId }).catch(() => {});
		throw storageService.isQuotaExceededError({ error })
			? new ExchangeError("There isn't enough free space for this project's media.")
			: error;
	}

	await loadPacks();
	const missing = contents.looks.filter(({ type }) => !findCatalogEntry(type));
	if (missing.length > 0) {
		warnings.add(
			`This project uses ${plural(missing.length, "effect")} you haven't installed: ${missing.map((look) => (look.source ? `${look.name} (${look.source})` : look.name)).join(", ")}. Those parts won't show until you add ${missing.length === 1 ? "it" : "them"}.`,
		);
	}
	return { projectId, name, warnings: warnings.list() };
}
