import { create } from "zustand";

interface MediaFolderView {
	/** The open folder. One that is gone counts as none. */
	folderId: string | null;
	query: string;
	/** The folder whose name is being typed. */
	renamingId: string | null;
}

/** What the media library shows. Kept here so it is still there after a look at another tab. */
export const useMediaFolderView = create<MediaFolderView>()(() => ({ folderId: null, query: "", renamingId: null }));
