import { describe, expect, test } from "bun:test";

const { registerDefaultEffects } = await import("@/effects/definitions");
const { registerDefaultGraphics } = await import("@/graphics/definitions");
const { layoutTitle } = await import("@/titles/layout");
const { getTitleTemplate, TITLE_TEMPLATES } = await import("@/titles/templates");
const { buildTemplateTracks } = await import("../build");
const { DESIGNS } = await import("../designs");
const { layoutDesign } = await import("../layout");
const { knownParams, readTemplateFile, writeTemplateFile } = await import("../saved/format");
const { layoutSaved } = await import("../saved/layout");
const { saveTemplate } = await import("../saved/save");
const { appVocabulary } = await import("../saved/vocabulary");
const { effectsRegistry } = await import("@/effects/registry");
const { hasMotion, resolveMotion } = await import("@/motion/resolve-motion");
import type { MeasureText } from "@/titles/layout";
import type { SceneTracks } from "@/timeline";
import type { MediaTime } from "@/wasm";
import type { SourceTrack } from "../saved/save";
import type { Plan, TemplateMedia } from "../types";

registerDefaultEffects();
registerDefaultGraphics();

const T = 120_000;
const canvases = [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }];
const fps = { numerator: 30_000, denominator: 1001 };
const media: TemplateMedia[] = Array.from({ length: 7 }, (_, index) =>
	index % 2 === 0 ? { id: `v${index}`, type: "video", name: `V${index}`, width: 1920, height: 1080, seconds: 9.7 } : { id: `p${index}`, type: "image", name: `P${index}`, width: 3000, height: 4000 },
);
const empty = (): SceneTracks => ({ main: { id: "main", name: "Main", type: "video", muted: false, hidden: false, elements: [] } as unknown as SceneTracks["main"], overlay: [], audio: [] });

/** Letters about as wide as real ones. */
const measure: MeasureText = ({ params, canvas }) => {
	const size = (Number(params.fontSize) * canvas.height) / 90;
	const lines = String(params.content).split("\n");
	return { width: Math.max(...lines.map((line) => line.length)) * size * 0.55, lines: lines.length, up: size * 0.35, down: size * 0.35 };
};

const titlesOf = ({ plan, canvas }: { plan: Plan; canvas: { width: number; height: number } }) =>
	plan.titles.flatMap(({ template, start, seconds }) => {
		const found = typeof template === "string" ? getTitleTemplate(template) : template;
		if (!found) throw new Error("missing title");
		return layoutTitle({ template: { ...found, seconds }, canvas, measure }).map((clip) => ({ ...clip, start: clip.start + start }));
	});

const make = ({ plan, canvas, tracks = empty(), startTime = 0, music }: { plan: Plan; canvas: { width: number; height: number }; tracks?: SceneTracks; startTime?: number; music?: { id: string; name: string; seconds: number } }) =>
	buildTemplateTracks({ plan, titleClips: titlesOf({ plan, canvas }), music, tracks, startTime: startTime as MediaTime, fps });

const everyTrack = ({ main, overlay, audio }: SceneTracks) => [...overlay, main, ...audio];

describe.each(DESIGNS.map((design) => [design.id, design] as const))("%s", (_, design) => {
	test.each(canvases)("makes clean tracks on %p", (canvas) => {
		const plan = layoutDesign({ design, media, canvas });
		const { tracks, elements } = make({ plan, canvas });
		const frame = (T * fps.denominator) / fps.numerator;

		expect(tracks.main.elements[0].startTime as number).toBe(0);
		tracks.main.elements.slice(1).forEach((element, index) => {
			const before = tracks.main.elements[index];
			expect(element.startTime as number).toBe(before.startTime + before.duration);
			expect(Math.abs(element.startTime / frame - Math.round(element.startTime / frame)) * frame).toBeLessThanOrEqual(0.5);
		});
		for (const track of everyTrack(tracks)) {
			expect(track.elements.length).toBeGreaterThan(0);
			track.elements.forEach((element, index) => {
				expect(element.duration).toBeGreaterThan(0);
				expect(element.trimStart).toBeGreaterThanOrEqual(0);
				expect(element.trimEnd).toBeGreaterThanOrEqual(0);
				if (element.type === "video") expect(element.trimStart + element.duration + element.trimEnd).toBe(Math.round(9.7 * T));
				const next = track.elements[index + 1];
				if (next) expect(next.startTime).toBeGreaterThanOrEqual(element.startTime + element.duration);
			});
		}
		expect(elements).toHaveLength(everyTrack(tracks).reduce((count, track) => count + track.elements.length, 0));
	});

	test.each(canvases)("moving clips never uncover the edge of %p", (canvas) => {
		const plan = layoutDesign({ design, media, canvas });
		const gaps = new Set<string>();
		for (const { params, lane, mask, media: source, seconds } of plan.clips) {
			// The lowest track fills the canvas. Arriving motion may show what is behind it for a moment.
			if (lane !== 0 || mask || !hasMotion({ params })) continue;
			const contain = Math.min(canvas.width / (source.width ?? 1), canvas.height / (source.height ?? 1));
			const size = { width: (source.width ?? 0) * contain * Number(params["transform.scaleX"]), height: (source.height ?? 0) * contain * Number(params["transform.scaleY"]) };
			const arriving = params["motion.in"] ? 0.6 : 0;
			for (let at = arriving; at < seconds; at += 0.05) {
				const { scale, dx, dy, rotate } = resolveMotion({ params, localTime: at * T, duration: seconds * T });
				const angle = (Math.abs(rotate) * Math.PI) / 180;
				// How far the canvas reaches in the picture that was turned and moved.
				const reach = {
					x: (canvas.width / 2 + Math.abs(dx) * canvas.width) * Math.cos(angle) + (canvas.height / 2 + Math.abs(dy) * canvas.height) * Math.sin(angle),
					y: (canvas.height / 2 + Math.abs(dy) * canvas.height) * Math.cos(angle) + (canvas.width / 2 + Math.abs(dx) * canvas.width) * Math.sin(angle),
				};
				const missing = Math.max(reach.x - (size.width * scale) / 2, reach.y - (size.height * scale) / 2);
				if (missing > 1) gaps.add(`${params["motion.loop"]} ${params["motion.loop.intensity"]}`);
			}
		}
		expect([...gaps]).toEqual([]);
	});

	test("every effect setting exists and is in range", () => {
		const plan = layoutDesign({ design, media, canvas: canvases[0] });
		const vocabulary = appVocabulary();
		for (const { type, params } of [...plan.over, ...plan.clips.flatMap(({ effects }) => effects)]) {
			expect(effectsRegistry.has(type)).toBe(true);
			const definitions = vocabulary.effect(type) ?? [];
			for (const [key, value] of Object.entries(params)) {
				const definition = definitions.find((candidate) => candidate.key === key);
				expect(`${type} ${key} ${definition ? "exists" : "is missing"}`).toBe(`${type} ${key} exists`);
				if (definition?.type === "number") {
					expect(value as number).toBeGreaterThanOrEqual(definition.min);
					expect(value as number).toBeLessThanOrEqual(definition.max ?? Number.POSITIVE_INFINITY);
				}
			}
		}
	});

	test("can be saved as a template, sent to someone and used again", () => {
		const canvas = canvases[0];
		const plan = layoutDesign({ design, media, canvas });
		const { tracks } = make({ plan, canvas });
		const { file } = saveTemplate({
			name: design.name,
			tracks: [tracks.main, ...[...tracks.overlay].reverse(), ...tracks.audio] as unknown as SourceTrack[],
			media: new Map(media.map((item) => [item.id, item])),
			canvas,
			ticksPerSecond: T,
			vocabulary: appVocabulary(),
		});
		const read = readTemplateFile({ text: writeTemplateFile(file), vocabulary: appVocabulary() });
		expect(read).toEqual(JSON.parse(JSON.stringify(file)));
		// Nothing the titles are made of was lost or changed on the way.
		const drawings = [...tracks.overlay].reverse().flatMap((track) => track.elements).filter(({ type }) => type === "text" || type === "graphic");
		expect(file.graphics).toHaveLength(drawings.length);
		file.graphics.forEach((graphic, index) => {
			const { params } = drawings[index];
			expect(Object.keys(params).filter((key) => graphic.params[key] === undefined)).toEqual([]);
			for (const [key, value] of Object.entries(graphic.params)) expect(`${key} ${value}`).toBe(`${key} ${params[key]}`);
		});
		const again = layoutSaved({ file: read, media, canvas });
		expect(again.seconds).toBeCloseTo(plan.seconds, 1);
		expect(again.clips).toHaveLength(plan.clips.length);
		// The same places: a picture that filled half the canvas still does.
		const size = ({ params }: Plan["clips"][number]) => [params["transform.positionX"], params["transform.positionY"]].map((value) => Math.round(Number(value) / 20));
		const order = (clips: Plan["clips"]) => [...clips].sort((a, b) => a.start - b.start || a.lane - b.lane).map(size);
		expect(order(again.clips)).toEqual(order(plan.clips));
	});
});

test("every title of the app can be part of a template without changing", () => {
	const vocabulary = appVocabulary();
	const changes = new Set<string>();
	for (const canvas of canvases) {
		for (const template of TITLE_TEMPLATES) {
			for (const { type, definitionId, params } of layoutTitle({ template, canvas, measure })) {
				const definitions = (type === "text" ? vocabulary.text : vocabulary.shape(definitionId ?? "")) ?? [];
				const known = knownParams({ params, definitions });
				for (const [key, value] of Object.entries(params)) if (known[key] !== value) changes.add(`${type} ${key}: ${value} became ${known[key]}`);
			}
		}
	}
	expect([...changes]).toEqual([]);
});

describe("a timeline that has something on it", () => {
	const canvas = canvases[0];
	const plan = layoutDesign({ design: DESIGNS[0], media, canvas });
	const existing = () => {
		const tracks = empty();
		const clip = { id: "old", type: "image", name: "Old", mediaId: "p1", startTime: 0, duration: 4 * T, trimStart: 0, trimEnd: 0, params: {} };
		return { ...tracks, main: { ...tracks.main, elements: [clip] } as unknown as SceneTracks["main"] };
	};

	test("the edit follows on the main track where that is free", () => {
		const { tracks } = make({ plan, canvas, tracks: existing(), startTime: 4 * T });
		expect(tracks.main.elements[0].id).toBe("old");
		expect(tracks.main.elements.length).toBeGreaterThan(3);
	});

	test("and goes above it where it isn't", () => {
		const before = existing();
		const { tracks } = make({ plan, canvas, tracks: before, startTime: T });
		expect(tracks.main).toBe(before.main);
		expect(tracks.overlay.some(({ type }) => type === "video")).toBe(true);
	});

	test("an empty main track isn't used in the middle: it always starts at zero", () => {
		expect(make({ plan, canvas, startTime: T }).tracks.main.elements).toHaveLength(0);
	});
});

test("a song goes under the edit and ends with it", () => {
	const canvas = canvases[0];
	const plan = layoutDesign({ design: DESIGNS[0], media, canvas });
	const { tracks } = make({ plan, canvas, music: { id: "song", name: "Song", seconds: 200 } });
	const [song] = tracks.audio[0].elements;
	const last = tracks.main.elements[tracks.main.elements.length - 1];
	expect(song.duration as number).toBe(last.startTime + last.duration);
	expect(song.duration + song.trimEnd).toBe(200 * T);
});

test("clips without sound of their own are muted, talking isn't", () => {
	const canvas = canvases[0];
	const mutedIn = (id: string) => {
		const design = DESIGNS.find((candidate) => candidate.id === id);
		if (!design) throw new Error("missing");
		return layoutDesign({ design, media: [media[0]], canvas }).clips.map(({ isMuted }) => isMuted);
	};
	expect(new Set(mutedIn("beat-cuts"))).toEqual(new Set([true]));
	// The blurred copy behind the speaker is silent, the speaker isn't.
	expect(mutedIn("podcast-clip")).toEqual([true, false]);
});
