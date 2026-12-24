import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { MediaAsset } from "@/media/types";
import { at, openProject } from "@/range/__tests__/open-project";
import { ScrubBar } from "../components/scrub-bar";
import { SourceViewer, Viewer } from "../components/source-viewer";
import { commandForKey } from "../keys";

const file = new File([], "file");
const assets: MediaAsset[] = [
	{ id: "film", name: "Beach.mp4", type: "video", file, url: "blob:film", duration: 10, fps: 25 },
	{ id: "photo", name: "Tree.jpg", type: "image", file, url: "blob:photo" },
	{ id: "lost", name: "Lost.mp4", type: "video", file, duration: 10 },
];

describe("the source viewer", () => {
	test("shows the file with its controls, and nothing while none is open", () => {
		openProject({ assets });
		expect(renderToStaticMarkup(<SourceViewer />)).toBe("");
		const html = renderToStaticMarkup(<Viewer asset={assets[0]} />);
		expect(html).toContain("Beach.mp4");
		expect(html).toContain('src="blob:film"');
		expect(html).toContain("00:00:10:00");
		for (const label of ["Insert", "Overwrite", "Add to end", "Drag to timeline"]) expect(html).toContain(label);
	});

	test("a photo has nothing to scrub, and a file without a picture says so", () => {
		openProject({ assets });
		expect(renderToStaticMarkup(<Viewer asset={assets[1]} />)).not.toContain('role="slider"');
		expect(renderToStaticMarkup(<Viewer asset={assets[2]} />)).toContain("be shown here");
	});

	test("the scrub bar shades the marked part", () => {
		const html = renderToStaticMarkup(
			<ScrubBar frame={25} lastFrame={249} fps={25} total={at(10)} marks={{ in: at(2), out: at(5) }} valueText="" onSeek={() => {}} />,
		);
		expect(html).toContain("left:20%;width:30%");
		expect(html).toContain("left:10%");
	});
});

describe("its keys", () => {
	test("follow the shortcuts of the edit, before and after I, O and J-K-L are actions", () => {
		expect(commandForKey({ action: "toggle-play", key: "k" })).toBe("toggle");
		expect(commandForKey({ action: "shuttle-forward", key: "l" })).toBe("faster");
		expect(commandForKey({ action: undefined, key: "i" })).toBe("markIn");
		expect(commandForKey({ action: "mark-in", key: "b" })).toBe("markIn");
		expect(commandForKey({ action: "cancel-interaction", key: "escape" })).toBe("close");
	});

	test("leave every other key to the edit", () => {
		expect(commandForKey({ action: "undo", key: "ctrl+z" })).toBeNull();
		expect(commandForKey({ action: "split", key: "," })).toBeNull();
		expect(commandForKey({ action: undefined, key: "x" })).toBeNull();
	});
});
