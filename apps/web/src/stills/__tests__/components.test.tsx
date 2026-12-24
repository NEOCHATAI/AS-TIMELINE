import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { clearMarks, markRange } from "@/range/actions";
import { at, emptyTracks, openProject } from "@/range/__tests__/open-project";
import { GifSetup } from "../components/gif-setup";
import { PictureSetup } from "../components/picture-setup";

const element = { id: "t", type: "text" as const, name: "t", startTime: at(0), duration: at(60), trimStart: at(0), trimEnd: at(0), params: {} };
const tracks = { ...emptyTracks, overlay: [{ id: "x", name: "x", type: "text" as const, hidden: false, elements: [element] }] };

test("the GIF form offers the marked part and warns about long ones", () => {
	const editor = openProject({ tracks });
	const form = () => renderToStaticMarkup(<GifSetup error={null} onExport={() => {}} />);
	expect(form()).toContain("Long GIFs get very big");
	expect(form()).not.toContain("Only the marked part");
	markRange({ editor, start: at(2), end: at(6) });
	expect(form()).toContain("Only the marked part");
	expect(form()).toContain("without sound");
	clearMarks({ editor });
});

test("both forms say what is wrong, and have nothing to save on an empty timeline", () => {
	openProject();
	const gif = renderToStaticMarkup(<GifSetup error="The disk is full." onExport={() => {}} />);
	const picture = renderToStaticMarkup(<PictureSetup error="The disk is full." onExport={async () => {}} />);
	for (const html of [gif, picture]) {
		expect(html).toContain("The disk is full.");
		expect(html).toContain("Nothing to export");
	}
	expect(picture).toContain("1920 × 1080");
});
