import { beforeAll, expect, test } from "bun:test";
import { applyMatch, type PreparedMatch } from "@/color-match/actions";
import { NO_MATCH } from "@/color-match/match";
import { elementsOf, openProject, scene, video } from "@/editing/__tests__/open-project";
import { buildDefaultEffectInstance } from "@/effects";
import { registerDefaultEffects } from "@/effects/definitions";
import type { MediaAsset } from "@/media/types";
import { copyGradeTo, gradeSameSource } from "../actions";

beforeAll(registerDefaultEffects);

const film = { id: "film", name: "film", type: "video", file: new File([], "film.mp4"), width: 1920, height: 1080 } as MediaAsset;

function open() {
	const graded = buildDefaultEffectInstance({ effectType: "grade-basic" });
	graded.params = { ...graded.params, temperature: 24, exposure: 0.4 };
	return openProject({
		assets: [film, { ...film, id: "other" }],
		tracks: scene({ main: [video("a", 0, 2, { effects: [graded] }), video("b", 2, 2, { from: 5 }), video("c", 4, 2, { mediaId: "other" })] }),
	});
}

/** The temperature of every grade on every clip. */
const effectsOf = (editor: ReturnType<typeof open>) =>
	Object.fromEntries(elementsOf(editor.scenes.getActiveScene().tracks).map((element) => [element.id, element.type === "video" ? (element.effects ?? []).map(({ params }) => params.temperature) : []]));

test("a grade copied to several clips is one step to undo", () => {
	const editor = open();
	const main = (elementId: string) => ({ trackId: "main", elementId });
	expect(copyGradeTo({ editor, from: main("a"), to: [main("b"), main("c")] })).toBe(2);
	expect(effectsOf(editor)).toEqual({ a: [24], b: [24], c: [24] });
	editor.command.undo();
	expect(effectsOf(editor)).toEqual({ a: [24], b: [], c: [] });
	expect(editor.command.canUndo()).toBe(false);
});

test("the same grade for one file leaves other files alone", () => {
	const editor = open();
	expect(gradeSameSource({ editor, from: { trackId: "main", elementId: "a" } })).toBe(1);
	expect(effectsOf(editor)).toEqual({ a: [24], b: [24], c: [] });
});

test("a match over several clips is one step to undo", () => {
	const editor = open();
	const prepared = ["b", "c"].map((clipId): PreparedMatch => ({ clipId, grade: { ...NO_MATCH, basic: { ...NO_MATCH.basic, temperature: 30 } } }));
	applyMatch({ editor, prepared, strength: 100 });
	expect(effectsOf(editor)).toEqual({ a: [24], b: [30], c: [30] });
	// Half as strong replaces it instead of adding to it.
	applyMatch({ editor, prepared, strength: 50 });
	expect(effectsOf(editor)).toEqual({ a: [24], b: [15], c: [15] });
	editor.command.undo();
	expect(effectsOf(editor)).toEqual({ a: [24], b: [30], c: [30] });
	editor.command.undo();
	expect(effectsOf(editor)).toEqual({ a: [24], b: [], c: [] });
	expect(editor.command.canUndo()).toBe(false);
});
