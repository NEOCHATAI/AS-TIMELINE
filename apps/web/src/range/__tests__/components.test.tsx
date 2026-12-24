import { beforeEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ExportButton } from "@/components/editor/export-button";
import type { EditorCore } from "@/core";
import { LoopButton } from "@/playback/components/loop-button";
import { SpeedBadge } from "@/playback/components/speed-badge";
import { clearMarks, markRange } from "../actions";
import { MarkedPartMenu } from "../components/marked-part-menu";
import { MarkedRange } from "../components/marked-range";
import { at, emptyTracks, openProject } from "./open-project";

const element = { id: "a", type: "text" as const, name: "a", startTime: at(0), duration: at(10), trimStart: at(0), trimEnd: at(0), params: {} };

let editor: EditorCore;
beforeEach(() => {
	editor = openProject({
		tracks: { ...emptyTracks, overlay: [{ id: "titles", name: "Text", type: "text", hidden: false, elements: [element] }] },
	});
});

describe("the marked part on screen", () => {
	test("is drawn where it is, with two ends to move", () => {
		expect(renderToStaticMarkup(<MarkedRange zoomLevel={1} />)).not.toContain("slider");
		markRange({ editor, start: at(2), end: at(4) });
		const html = renderToStaticMarkup(<MarkedRange zoomLevel={1} />);
		expect(html.match(/role="slider"/g)).toHaveLength(2);
		expect(html).toContain('aria-valuenow="2"');
		expect(html).toContain('aria-valuenow="4"');
		expect(html).toContain('aria-valuetext="00:00:04:00"');
	});

	test("brings its menu and its loop label", () => {
		expect(renderToStaticMarkup(<MarkedPartMenu />)).toBe("");
		expect(renderToStaticMarkup(<LoopButton />)).toContain('aria-label="Loop"');
		markRange({ editor, start: at(2), end: at(4) });
		expect(renderToStaticMarkup(<MarkedPartMenu />)).toContain("Marked part");
		expect(renderToStaticMarkup(<LoopButton />)).toContain('aria-label="Loop the marked part"');
		clearMarks({ editor });
		expect(renderToStaticMarkup(<MarkedPartMenu />)).toBe("");
	});
});

test("normal speed has no badge, and the export button is there", () => {
	expect(renderToStaticMarkup(<SpeedBadge />)).toBe("");
	expect(renderToStaticMarkup(<ExportButton />)).toContain("Export");
});
