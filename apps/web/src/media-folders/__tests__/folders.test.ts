import { describe, expect, test } from "bun:test";
import type { MediaAsset } from "@/media/types";
import { openProject } from "@/range/__tests__/open-project";
import { createMediaFolder, deleteMediaFolder, fileImported, getMediaFolders, moveToMediaFolder, renameMediaFolder } from "../actions";
import { assetsToShow, folderOf, type MediaFolder } from "../folders";

const asset = (id: string, name: string): MediaAsset => ({ id, name, type: "video", file: new File([], name) });
const assets = [asset("a", "Beach Day 01.mp4"), asset("b", "Interview – Zoë.mov"), asset("c", "beach drone.mp4"), asset("d", "Music.mp3")];
const inside = (folders: MediaFolder[]) => folders.map(({ name, assetIds }) => [name, ...assetIds]);

describe("folders", () => {
	test("take files, one folder per file, each change one undo step", () => {
		const editor = openProject({ assets });
		const beach = createMediaFolder({ editor, name: "Beach", assetIds: ["a"] });
		const people = createMediaFolder({ editor, name: "  People  " });
		moveToMediaFolder({ editor, assetIds: ["b", "c"], folderId: people });
		moveToMediaFolder({ editor, assetIds: ["c"], folderId: beach });
		expect(inside(getMediaFolders({ editor }))).toEqual([["Beach", "a", "c"], ["People", "b"]]);
		editor.command.undo();
		expect(inside(getMediaFolders({ editor }))).toEqual([["Beach", "a"], ["People", "b", "c"]]);
		editor.command.redo();
		moveToMediaFolder({ editor, assetIds: ["a", "b"], folderId: null });
		expect(inside(getMediaFolders({ editor }))).toEqual([["Beach", "c"], ["People"]]);
	});

	test("deleting one keeps its files in the library", () => {
		const editor = openProject({ assets });
		const id = createMediaFolder({ editor, assetIds: ["a", "b"] });
		deleteMediaFolder({ editor, folderId: id });
		expect(getMediaFolders({ editor })).toEqual([]);
		expect(editor.media.getAssets()).toHaveLength(4);
		editor.command.undo();
		expect(inside(getMediaFolders({ editor }))).toEqual([["New folder", "a", "b"]]);
	});

	test("names are unique and never empty", () => {
		const editor = openProject({ assets });
		createMediaFolder({ editor });
		const second = createMediaFolder({ editor });
		expect(getMediaFolders({ editor }).map(({ name }) => name)).toEqual(["New folder", "New folder 2"]);
		renameMediaFolder({ editor, folderId: second, name: "new FOLDER" });
		expect(getMediaFolders({ editor })[1].name).toBe("new FOLDER 2");
		expect(() => renameMediaFolder({ editor, folderId: second, name: "   " })).toThrow("name");
	});

	test("unknown files and folders are refused, and nothing changes without a reason", () => {
		const editor = openProject({ assets });
		const id = createMediaFolder({ editor, assetIds: ["a"] });
		const before = getMediaFolders({ editor });
		moveToMediaFolder({ editor, assetIds: ["a"], folderId: id });
		expect(getMediaFolders({ editor })).toBe(before);
		expect(() => moveToMediaFolder({ editor, assetIds: ["zzz"], folderId: id })).toThrow("media library");
		expect(() => moveToMediaFolder({ editor, assetIds: ["a"], folderId: "zzz" })).toThrow("folder");
	});

	test("files imported into an open folder land there, without an undo step", () => {
		const editor = openProject({ assets });
		const id = createMediaFolder({ editor });
		fileImported({ editor, assetIds: ["d"], folderId: id });
		expect(inside(getMediaFolders({ editor }))).toEqual([["New folder", "d"]]);
		editor.command.undo();
		expect(getMediaFolders({ editor })).toEqual([]);
		fileImported({ editor, assetIds: ["a"], folderId: id });
		expect(getMediaFolders({ editor })).toEqual([]);
	});

	test("a project without folders reads as having none, always the same list", () => {
		const editor = openProject({ assets });
		expect(getMediaFolders({ editor })).toBe(getMediaFolders({ editor }));
		expect(folderOf({ folders: getMediaFolders({ editor }), assetId: "a" })).toBeNull();
	});
});

describe("what is listed", () => {
	const folders: MediaFolder[] = [{ id: "f", name: "Beach", assetIds: ["a", "gone"] }];
	const names = (args: { folderId?: string | null; query?: string }) =>
		assetsToShow({ assets, folders, folderId: null, query: "", ...args }).map(({ id }) => id);

	test("the open folder, or the files in none", () => {
		expect(names({})).toEqual(["b", "c", "d"]);
		expect(names({ folderId: "f" })).toEqual(["a"]);
		expect(names({ folderId: "deleted" })).toEqual(["b", "c", "d"]);
	});

	test("a search finds all words in any order, in every folder, whatever the accents", () => {
		expect(names({ query: "beach" })).toEqual(["a", "c"]);
		expect(names({ query: " 01  BEACH " })).toEqual(["a"]);
		expect(names({ query: "zoe" })).toEqual(["b"]);
		expect(names({ query: "beach", folderId: "f" })).toEqual(["a", "c"]);
		expect(names({ query: "nothing" })).toEqual([]);
	});
});
