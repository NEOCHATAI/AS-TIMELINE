import { AddTrackCommand, BatchCommand, InsertElementCommand } from "@/commands";
import type { EditorCore } from "@/core";
import { prepareFonts } from "@/text/font-loading";
import type { CreateTimelineElement, OverlayTrack } from "@/timeline";
import { buildGraphicElement, buildTextElement } from "@/timeline/element-utils";
import { addMediaTime, mediaTimeFromSeconds, type MediaTime } from "@/wasm";
import { assignLanes, type Lane } from "./lanes";
import { layoutTitle } from "./layout";
import { measureTitleText } from "./paint";
import type { Item, TitleTemplate } from "./spec";
import { getTitleTemplate } from "./templates";
import type { CanvasSize, TitleClip } from "./types";

export function titleFonts({ template }: { template: TitleTemplate }): Array<{ family: string; weight: string; style: string }> {
	const fonts = new Map<string, { family: string; weight: string; style: string }>();
	const visit = (item: Item) => {
		if (item.kind === "text") {
			const font = { family: item.font, weight: String(item.weight ?? "normal"), style: item.italic ? "italic" : "normal" };
			fonts.set(Object.values(font).join("|"), font);
		}
		if (item.kind === "stack") item.children.forEach(visit);
	};
	for (const layer of [...template.layers, ...(template.tall ?? [])]) visit(layer.item);
	return [...fonts.values()];
}

/** The template's clips for a canvas, measured with its real fonts. */
export async function prepareTitle({ template, canvas }: { template: TitleTemplate; canvas: CanvasSize }): Promise<TitleClip[]> {
	await prepareFonts(titleFonts({ template }));
	return layoutTitle({ template, canvas, measure: measureTitleText });
}

function buildElement({ clip, startTime }: { clip: TitleClip; startTime: MediaTime }): CreateTimelineElement {
	const start = addMediaTime({ a: startTime, b: mediaTimeFromSeconds({ seconds: clip.start }) });
	const duration = mediaTimeFromSeconds({ seconds: clip.duration });
	if (clip.type === "text") return buildTextElement({ raw: { name: clip.name, duration, params: clip.params }, startTime: start });
	return {
		...buildGraphicElement({ definitionId: clip.definitionId ?? "rectangle", name: clip.name, startTime: start, params: clip.params }),
		duration,
	};
}

/** The top tracks, when they are the right kinds and free for as long as the title lasts. */
function reusableTracks({ overlay, lanes, from, until }: { overlay: readonly OverlayTrack[]; lanes: readonly Lane[]; from: number; until: number }): string[] | null {
	const top = overlay.slice(0, lanes.length).reverse();
	if (top.length < lanes.length) return null;
	const fits = top.every(
		(track, index) =>
			track.type === lanes[index].type &&
			!track.hidden &&
			track.elements.every((element) => element.startTime >= until || element.startTime + element.duration <= from),
	);
	return fits ? top.map(({ id }) => id) : null;
}

export interface InsertedTitle {
	elements: Array<{ trackId: string; elementId: string }>;
}

/** Adds clips above everything else at `startTime` as one undo step, and selects them. */
export function insertTitleClips({ editor, clips, startTime }: { editor: EditorCore; clips: readonly TitleClip[]; startTime: MediaTime }): InsertedTitle {
	const lanes = assignLanes({ clips });
	const built = lanes.map((lane) => lane.clips.map((clip) => buildElement({ clip, startTime })));
	const all = built.flat();
	const until = Math.max(...all.map((element) => element.startTime + element.duration));
	const reused = reusableTracks({ overlay: editor.scenes.getActiveScene().tracks.overlay, lanes, from: startTime, until });
	const newTracks = reused ? [] : lanes.map((lane) => new AddTrackCommand({ type: lane.type, index: 0 }));
	const trackIds = reused ?? newTracks.map((command) => command.getTrackId());
	const inserts = built.flatMap((elements, lane) =>
		elements.map((element) => ({
			trackId: trackIds[lane],
			command: new InsertElementCommand({ element, placement: { mode: "explicit", trackId: trackIds[lane] } }),
		})),
	);
	editor.command.execute({ command: new BatchCommand([...newTracks, ...inserts.map(({ command }) => command)]) });
	const elements = inserts.map(({ trackId, command }) => ({ trackId, elementId: command.getElementId() }));
	editor.selection.setSelectedElements({ elements });
	return { elements };
}

/** Throws when there is no such template. */
export async function insertTitleTemplate({
	editor,
	templateId,
	startTime = editor.playback.getCurrentTime(),
	texts = {},
}: {
	editor: EditorCore;
	templateId: string;
	startTime?: MediaTime;
	/** Replacement words by layer name, e.g. { Name: "Ana", Role: "Pilot" }. */
	texts?: Readonly<Record<string, string>>;
}): Promise<InsertedTitle> {
	const template = getTitleTemplate(templateId);
	if (!template) throw new Error(`There is no title called "${templateId}".`);
	const clips = await prepareTitle({ template: withTexts({ template, texts }), canvas: editor.project.getActive().settings.canvasSize });
	return insertTitleClips({ editor, clips, startTime });
}

/** Swaps words before the layout, so longer ones are wrapped and spaced properly. */
export function withTexts({ template, texts }: { template: TitleTemplate; texts: Readonly<Record<string, string>> }): TitleTemplate {
	const wanted = new Map(Object.entries(texts).map(([name, value]) => [name.toLowerCase(), value]));
	if (wanted.size === 0) return template;
	const swap = (item: Item): Item => {
		if (item.kind === "text") return { ...item, text: wanted.get(item.name.toLowerCase()) ?? item.text };
		return item.kind === "stack" ? { ...item, children: item.children.map(swap) } : item;
	};
	const layers = (list: TitleTemplate["layers"]) => list.map((layer) => ({ ...layer, item: swap(layer.item) }));
	return { ...template, layers: layers(template.layers), ...(template.tall ? { tall: layers(template.tall) } : {}) };
}

/** The names and sample words of a template's texts, for forms and agents. */
export function titleTexts({ template }: { template: TitleTemplate }): Array<{ name: string; text: string }> {
	const found: Array<{ name: string; text: string }> = [];
	const visit = (item: Item) => {
		if (item.kind === "text") found.push({ name: item.name, text: item.text });
		if (item.kind === "stack") item.children.forEach(visit);
	};
	for (const layer of template.layers) visit(layer.item);
	return found;
}
