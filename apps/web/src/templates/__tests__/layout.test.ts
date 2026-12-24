import { describe, expect, test } from "bun:test";

const { DESIGNS } = await import("../designs");
const { layoutDesign } = await import("../layout");
const { getTitleTemplate } = await import("@/titles/templates");
const { getTransition } = await import("@/transitions/definitions");
const { GRADE_PRESETS } = await import("@/grading/presets");
const { EDGE_MOTIONS, LOOP_MOTIONS } = await import("@/motion/presets");
import type { Item, TitleTemplate } from "@/titles/spec";
import type { TemplateMedia } from "../types";

const CANVASES = { "16:9": { width: 1920, height: 1080 }, "9:16": { width: 1080, height: 1920 }, "1:1": { width: 1080, height: 1080 } };

const video = (index: number, seconds: number): TemplateMedia => ({ id: `video-${index}`, type: "video", name: `Video ${index}`, width: 1920, height: 1080, seconds });
const photo = (index: number): TemplateMedia => ({ id: `photo-${index}`, type: "image", name: `Photo ${index}`, width: 3000, height: 4000 });
/** Long and very short videos, and photos, as people have them. */
const mixed = (count: number) => Array.from({ length: count }, (_, index) => (index % 3 === 1 ? photo(index) : video(index, index % 4 === 0 ? 24 : 1.1)));

const textNames = (item: Item): string[] => (item.kind === "text" ? [item.name] : item.kind === "stack" ? item.children.flatMap(textNames) : []);
const namesOf = (template: TitleTemplate) => [...template.layers, ...(template.tall ?? [])].flatMap(({ item }) => textNames(item));

describe.each(DESIGNS.map((design) => [design.id, design] as const))("%s", (_, design) => {
	describe.each(Object.entries(CANVASES))("on %s", (_shape, canvas) => {
		test.each([1, 3, 20])("with %d clips", (count) => {
			const media = mixed(count);
			const plan = layoutDesign({ design, media, canvas });
			expect(plan.seconds).toBeGreaterThan(1);

			// The lowest track is never empty, and ends with the edit.
			const base = plan.clips.filter(({ lane }) => lane === 0);
			let end = 0;
			for (const clip of base) {
				expect(clip.start).toBeCloseTo(end, 6);
				end = clip.start + clip.seconds;
			}
			expect(end).toBeCloseTo(plan.seconds, 6);

			// Every clip was used.
			expect(new Set(plan.clips.map((clip) => clip.media.id)).size).toBe(count);

			for (const clip of plan.clips) {
				expect(clip.seconds).toBeGreaterThan(0.1);
				expect(clip.from).toBeGreaterThanOrEqual(0);
				if (clip.media.seconds) expect(clip.from + clip.seconds).toBeLessThanOrEqual(clip.media.seconds + 1e-6);
				for (const value of Object.values(clip.params)) if (typeof value === "number") expect(Number.isFinite(value)).toBe(true);
			}

			// Clips on one track never overlap.
			for (const lane of new Set(plan.clips.map((clip) => clip.lane))) {
				const inOrder = plan.clips.filter((clip) => clip.lane === lane).sort((a, b) => a.start - b.start);
				inOrder.slice(1).forEach((clip, index) => expect(clip.start).toBeGreaterThanOrEqual(inOrder[index].start + inOrder[index].seconds - 1e-6));
			}

			for (const title of plan.titles) {
				expect(title.start).toBeGreaterThanOrEqual(0);
				expect(title.start + title.seconds).toBeLessThanOrEqual(plan.seconds + 1e-6);
			}
		});
	});

	test("only uses titles, transitions, colours and movements the app has", () => {
		const plans = Object.values(CANVASES).flatMap((canvas) => [1, 3, 20].map((count) => layoutDesign({ design, media: mixed(count), canvas })));
		const edges = new Set<unknown>(["none", ...EDGE_MOTIONS.map(({ id }) => id)]);
		const loops = new Set<unknown>(["none", ...LOOP_MOTIONS.map(({ id }) => id)]);
		for (const plan of plans) {
			for (const { template, texts } of plan.titles) {
				const found = typeof template === "string" ? getTitleTemplate(template) : template;
				if (!found) throw new Error(`No title called ${template}`);
				const names = namesOf(found);
				for (const name of Object.keys(texts)) expect(names).toContain(name);
			}
			for (const { transitionIn, params } of plan.clips) {
				if (transitionIn) expect(getTransition(transitionIn.type)).toBeDefined();
				if (params["motion.in"] !== undefined) expect(edges.has(params["motion.in"])).toBe(true);
				if (params["motion.loop"] !== undefined) expect(loops.has(params["motion.loop"])).toBe(true);
			}
		}
	});
});

test("there are ten designs with their own names", () => {
	expect(DESIGNS).toHaveLength(10);
	expect(new Set(DESIGNS.map(({ id }) => id)).size).toBe(10);
	// Colours are looked up by name, so a wrong one would go unnoticed.
	expect(GRADE_PRESETS.length).toBeGreaterThan(0);
	for (const design of DESIGNS) if (design.id !== "before-after") expect(design.look?.length).toBeGreaterThan(0);
});

test("cuts land on the beats of a song", () => {
	const design = DESIGNS.find(({ id }) => id === "beat-cuts");
	if (!design) throw new Error("missing");
	const beats = Array.from({ length: 200 }, (_, index) => 0.13 + index * 0.47);
	const plan = layoutDesign({ design, media: Array.from({ length: 12 }, (_, index) => video(index, 20)), canvas: CANVASES["16:9"], beats });
	const cuts = plan.clips.filter(({ lane, start }) => lane === 0 && start > 0).map(({ start }) => start);
	expect(cuts.length).toBeGreaterThan(5);
	for (const cut of cuts) expect(beats.some((beat) => Math.abs(beat - cut) < 1e-6)).toBe(true);
});

test("a video that comes back shows another part", () => {
	const design = DESIGNS.find(({ id }) => id === "beat-cuts");
	if (!design) throw new Error("missing");
	const plan = layoutDesign({ design, media: [video(0, 60)], canvas: CANVASES["16:9"] });
	const starts = plan.clips.map(({ from }) => from);
	expect(new Set(starts).size).toBe(starts.length);
	expect([...starts].sort((a, b) => a - b)).toEqual(starts);
});

test("no clips at all is said in plain words", () => {
	expect(() => layoutDesign({ design: DESIGNS[0], media: [], canvas: CANVASES["1:1"] })).toThrow("Pick at least one photo or video.");
});
