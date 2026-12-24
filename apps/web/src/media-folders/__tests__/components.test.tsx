import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { openProject } from "@/range/__tests__/open-project";
import { FolderList } from "../components/folder-list";
import { LibraryBar } from "../components/library-bar";

const folder = { id: "f", name: "Beach", assetIds: ["a", "b"] };

test("the bar has a search and, in a folder, a way back", () => {
	openProject();
	const closed = renderToStaticMarkup(<LibraryBar open={null} getSelected={() => []} />);
	expect(closed).toContain('aria-label="Search media"');
	expect(closed).toContain('aria-label="New folder"');
	expect(closed).not.toContain("All media");
	const open = renderToStaticMarkup(<LibraryBar open={folder} getSelected={() => []} />);
	expect(open).toContain("All media");
	expect(open).toContain("Beach");
});

test("folders are shown as tiles and as rows, with how many files are in them", () => {
	openProject();
	for (const isGrid of [true, false]) {
		const html = renderToStaticMarkup(<FolderList folders={[folder]} countIn={() => 2} isGrid={isGrid} getSelected={() => []} />);
		expect(html).toContain("Beach");
		expect(html).toContain(">2<");
	}
	expect(renderToStaticMarkup(<FolderList folders={[]} countIn={() => 0} isGrid getSelected={() => []} />)).toBe("");
});
