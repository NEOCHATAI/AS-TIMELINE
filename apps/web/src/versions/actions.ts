// Keeping versions of a project, and going back to one.

import type { EditorCore } from "@/core";
import { loadFonts } from "@/fonts/google-fonts";
import type { TProject } from "@/project/types";
import { migrateRecord } from "@/services/storage/migrations";
import { fromProjectRecord, toProjectRecord } from "@/services/storage/project-record";
import type { TimelineElement, TScene } from "@/timeline";
import { getElementFontFamilies } from "@/timeline/element-utils";
import { getProjectDurationFromScenes } from "@/timeline/scenes";
import { generateUUID } from "@/utils/id";
import { RestoreVersionCommand } from "./restore-command";
import { pack, unpack } from "./pack";
import { findOutdated } from "./policy";
import { listVersions, readVersion, removeVersions, saveVersion } from "./storage";
import type { VersionInfo, VersionReason } from "./types";

const elementsOf = (scenes: readonly TScene[]): TimelineElement[] =>
	scenes.flatMap(({ tracks }) => [...tracks.overlay, tracks.main, ...tracks.audio].flatMap((track) => track.elements as TimelineElement[]));

/** The open project as it is on screen now. */
export function snapshotOf({ editor }: { editor: EditorCore }): TProject | null {
	const project = editor.project.getActiveOrNull();
	return project && { ...project, scenes: editor.scenes.getScenes() };
}

export async function keepSnapshot({
	project,
	reason,
	name,
	at = Date.now(),
}: {
	project: TProject;
	reason: VersionReason;
	name?: string;
	at?: number;
}): Promise<VersionInfo> {
	const projectId = project.metadata.id;
	const record = toProjectRecord({ project });
	const info: VersionInfo = {
		id: generateUUID(),
		at,
		reason,
		...(name && { name }),
		duration: getProjectDurationFromScenes({ scenes: project.scenes }),
		clips: elementsOf(project.scenes).length,
	};
	// The picture in the project list is large and says nothing a date doesn't.
	const data = await pack({ ...record, metadata: { ...record.metadata, thumbnail: undefined } });
	await saveVersion({ projectId, version: { ...info, data } });
	const outdated = findOutdated({ versions: await listVersions({ projectId }), now: Date.now() });
	if (outdated.length > 0) await removeVersions({ projectId, ids: outdated });
	return info;
}

export async function keepVersion({
	editor,
	reason = "named",
	name,
}: {
	editor: EditorCore;
	reason?: VersionReason;
	name?: string;
}): Promise<VersionInfo> {
	const project = snapshotOf({ editor });
	if (!project) throw new Error("No project is open.");
	return keepSnapshot({ project, reason, name: name?.trim().slice(0, 80) });
}

/** Goes back to a version. What is on screen now is kept first, and undo works too. */
export async function restoreVersion({ editor, id }: { editor: EditorCore; id: string }): Promise<{ missingMedia: number }> {
	const active = editor.project.getActiveOrNull();
	if (!active) throw new Error("No project is open.");
	const projectId = active.metadata.id;
	const stored = await readVersion({ projectId, id });
	if (!stored) throw new Error("That version is no longer there. Open the list again.");

	const record = await migrateRecord({ projectId, record: (await unpack(stored.data)) as Record<string, unknown> });
	const { scenes, currentSceneId, settings } = fromProjectRecord({ record });
	if (scenes.length === 0) throw new Error("That version is damaged and can't be opened.");
	await loadFonts({ families: [...new Set(scenes.flatMap(({ tracks }) => getElementFontFamilies({ tracks })))] });
	await keepVersion({ editor, reason: "restore" });
	if (editor.project.getActiveOrNull()?.metadata.id !== projectId) throw new Error("The project was closed.");

	editor.playback.pause();
	editor.command.execute({ command: new RestoreVersionCommand({ scenes, currentSceneId, settings }), ripple: false });
	const here = new Set(editor.media.getAssets().map((asset) => asset.id));
	const used = new Set(elementsOf(scenes).flatMap((element) => ("mediaId" in element && element.mediaId ? [element.mediaId] : [])));
	return { missingMedia: [...used].filter((mediaId) => !here.has(mediaId)).length };
}
