import { UpdateProjectSettingsCommand } from "@/commands/project";
import type { EditorCore } from "@/core";
import { generateUUID } from "@/utils/id";
import { freeName, type MediaFolder, moveAssets } from "./folders";

const NO_FOLDERS: MediaFolder[] = [];
const MAX_NAME = 80;

export function getMediaFolders({ editor }: { editor: EditorCore }): MediaFolder[] {
	return editor.project.getActiveOrNull()?.settings.mediaFolders ?? NO_FOLDERS;
}

/** Makes a folder, with files in it if some are given. Returns its id. */
export function createMediaFolder({
	editor,
	name,
	assetIds = [],
}: {
	editor: EditorCore;
	name?: string;
	assetIds?: readonly string[];
}): string {
	requireAssets({ editor, assetIds });
	const folders = getMediaFolders({ editor });
	const wanted = name === undefined ? undefined : cleanName(name);
	const folder: MediaFolder = { id: generateUUID(), name: freeName({ folders, base: wanted }), assetIds: [] };
	save({ editor, folders: moveAssets({ folders: [...folders, folder], assetIds, folderId: folder.id }) });
	return folder.id;
}

export function renameMediaFolder({ editor, folderId, name }: { editor: EditorCore; folderId: string; name: string }): void {
	const folder = requireFolder({ editor, folderId });
	const wanted = cleanName(name);
	if (wanted === folder.name) return;
	const others = getMediaFolders({ editor }).filter(({ id }) => id !== folderId);
	const free = freeName({ folders: others, base: wanted });
	save({ editor, folders: getMediaFolders({ editor }).map((item) => (item.id === folderId ? { ...item, name: free } : item)) });
}

/** Puts files in a folder, or in none when `folderId` is null. */
export function moveToMediaFolder({
	editor,
	assetIds,
	folderId,
}: {
	editor: EditorCore;
	assetIds: readonly string[];
	folderId: string | null;
}): void {
	if (folderId !== null) requireFolder({ editor, folderId });
	requireAssets({ editor, assetIds });
	const folders = getMediaFolders({ editor });
	const moved = moveAssets({ folders, assetIds, folderId });
	if (moved.some((folder, index) => folder !== folders[index])) save({ editor, folders: moved });
}

/** Deletes the folder. Its files stay in the library. */
export function deleteMediaFolder({ editor, folderId }: { editor: EditorCore; folderId: string }): void {
	requireFolder({ editor, folderId });
	save({ editor, folders: getMediaFolders({ editor }).filter(({ id }) => id !== folderId) });
}

/** For files that were just imported into an open folder. Importing isn't an undo step, so neither is this. */
export function fileImported({ editor, assetIds, folderId }: { editor: EditorCore; assetIds: readonly string[]; folderId: string }): void {
	const folders = getMediaFolders({ editor });
	// The folder may have been deleted while the files were read.
	if (assetIds.length === 0 || !folders.some(({ id }) => id === folderId)) return;
	void editor.project.updateSettings({
		settings: { mediaFolders: moveAssets({ folders, assetIds, folderId }) },
		pushHistory: false,
	});
}

function save({ editor, folders }: { editor: EditorCore; folders: MediaFolder[] }): void {
	editor.command.execute({ command: new UpdateProjectSettingsCommand({ mediaFolders: folders }), ripple: false });
}

function cleanName(name: string): string {
	const cleaned = name.replace(/\s+/g, " ").trim().slice(0, MAX_NAME).trim();
	if (!cleaned) throw new Error("Give the folder a name.");
	return cleaned;
}

function requireFolder({ editor, folderId }: { editor: EditorCore; folderId: string }): MediaFolder {
	const folder = getMediaFolders({ editor }).find(({ id }) => id === folderId);
	if (!folder) throw new Error("That folder isn't there any more.");
	return folder;
}

function requireAssets({ editor, assetIds }: { editor: EditorCore; assetIds: readonly string[] }): void {
	const known = new Set(editor.media.getAssets().map(({ id }) => id));
	if (!assetIds.every((id) => known.has(id))) throw new Error("Some of those files aren't in the media library any more.");
}
