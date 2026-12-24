export interface MediaFolder {
	id: string;
	name: string;
	/** Files that were deleted stay listed, so undo puts them back where they were. */
	assetIds: string[];
}

declare module "@/project/types" {
	interface TProjectSettings {
		/** Folders of the media library, in the order they are shown. */
		mediaFolders?: MediaFolder[];
	}
}

const NEW_NAME = "New folder";

/** "New folder", "New folder 2"… */
export function freeName({ folders, base = NEW_NAME }: { folders: readonly MediaFolder[]; base?: string }): string {
	const taken = new Set(folders.map(({ name }) => plain(name)));
	let name = base;
	for (let number = 2; taken.has(plain(name)); number++) name = `${base} ${number}`;
	return name;
}

/** A file is in one folder at most; `folderId` null takes it out of all. Unchanged folders stay the same object. */
export function moveAssets({
	folders,
	assetIds,
	folderId,
}: {
	folders: readonly MediaFolder[];
	assetIds: readonly string[];
	folderId: string | null;
}): MediaFolder[] {
	const moving = new Set(assetIds);
	return folders.map((folder) => {
		if (folder.id === folderId) {
			const added = [...moving].filter((id) => !folder.assetIds.includes(id));
			return added.length === 0 ? folder : { ...folder, assetIds: [...folder.assetIds, ...added] };
		}
		const kept = folder.assetIds.filter((id) => !moving.has(id));
		return kept.length === folder.assetIds.length ? folder : { ...folder, assetIds: kept };
	});
}

export function folderOf({ folders, assetId }: { folders: readonly MediaFolder[]; assetId: string }): MediaFolder | null {
	return folders.find(({ assetIds }) => assetIds.includes(assetId)) ?? null;
}

/** What to list. A search looks in all folders; without one it is the open folder, or the files in none. */
export function assetsToShow<TAsset extends { id: string; name: string }>({
	assets,
	folders,
	folderId,
	query,
}: {
	assets: readonly TAsset[];
	folders: readonly MediaFolder[];
	folderId: string | null;
	query: string;
}): TAsset[] {
	const words = plain(query).split(/\s+/).filter(Boolean);
	if (words.length > 0) {
		return assets.filter(({ name }) => {
			const text = plain(name);
			return words.every((word) => text.includes(word));
		});
	}
	const open = folders.find(({ id }) => id === folderId);
	const inside = new Set(open ? open.assetIds : folders.flatMap(({ assetIds }) => assetIds));
	return assets.filter(({ id }) => inside.has(id) === Boolean(open));
}

/** Without capitals and accents. */
function plain(text: string): string {
	return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}
