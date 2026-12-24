import { IndexedDBAdapter } from "@/services/storage/indexeddb-adapter";
import type { StoredVersion, VersionInfo } from "./types";

const open = (projectId: string) =>
	new IndexedDBAdapter<StoredVersion>({ dbName: `video-editor-versions-${projectId}`, storeName: "versions", version: 1 });

export const saveVersion = ({ projectId, version }: { projectId: string; version: StoredVersion }) =>
	open(projectId).set({ key: version.id, value: version });

/** Newest first. The packed projects stay on the disk until one is read. */
export async function listVersions({ projectId }: { projectId: string }): Promise<VersionInfo[]> {
	const versions = await open(projectId).getAll();
	return versions.map(({ data: _data, ...info }) => info).toSorted((a, b) => b.at - a.at);
}

export const readVersion = ({ projectId, id }: { projectId: string; id: string }) => open(projectId).get(id);

export async function removeVersions({ projectId, ids }: { projectId: string; ids: string[] }): Promise<void> {
	const versions = open(projectId);
	for (const id of ids) await versions.remove(id);
}

export const removeAllVersions = ({ projectId }: { projectId: string }) => open(projectId).clear();
