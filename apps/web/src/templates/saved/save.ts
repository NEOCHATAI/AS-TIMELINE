// Makes a template out of a timeline: clips become places for other clips, while
// titles, shapes, effects and transitions stay as they are.

import type { ParamValues } from "@/params";
import type { ElementTransition } from "@/transitions/types";
import type { CanvasSize, Cell, EffectStep, FrameMask, PlanGraphic, PlanTransition, TemplateMedia } from "../types";
import { TemplateError } from "../types";
import { knownParams, MASK_KINDS, MASK_PARAMS, MOST_GRAPHICS, MOST_SLOTS, type SavedSlot, TEMPLATE_KIND, TEMPLATE_VERSION, type TemplateFile, type Vocabulary } from "./format";

/** The parts of a timeline clip that matter here, so this can be tested without the editor. */
export interface SourceElement {
	type: string;
	name: string;
	startTime: number;
	duration: number;
	params: ParamValues;
	mediaId?: string;
	definitionId?: string;
	effectType?: string;
	hidden?: boolean;
	effects?: ReadonlyArray<{ type: string; params: ParamValues; enabled: boolean }>;
	masks?: ReadonlyArray<{ type: string; params: object; limits?: unknown }>;
	matte?: unknown;
	parent?: unknown;
	transitionIn?: ElementTransition;
	transitionOut?: ElementTransition;
}

export interface SourceTrack {
	hidden?: boolean;
	muted?: boolean;
	elements: readonly SourceElement[];
}

export interface SavedTemplate {
	file: TemplateFile;
	/** What a template can't hold, in plain words. */
	leftOut: string[];
}

const round = (value: number) => Math.round(value * 10_000) / 10_000;

/** Where a clip is on the canvas, as shares of it. Its rectangular mask counts as its edge. */
function cellOf({ params, media, canvas, mask }: { params: ParamValues; media: TemplateMedia | undefined; canvas: CanvasSize; mask: FrameMask | undefined }): Cell {
	const number = (key: string, fallback: number) => (typeof params[key] === "number" ? params[key] : fallback);
	const width = media?.width || canvas.width;
	const height = media?.height || canvas.height;
	const contain = Math.min(canvas.width / width, canvas.height / height);
	const size = { width: (width * contain * Math.abs(number("transform.scaleX", 1))) / canvas.width, height: (height * contain * Math.abs(number("transform.scaleY", 1))) / canvas.height };
	const cell = { x: 0.5 + number("transform.positionX", 0) / canvas.width, y: 0.5 + number("transform.positionY", 0) / canvas.height, ...size };
	if (mask) {
		const part = (key: string, fallback: number) => (typeof mask.params[key] === "number" ? mask.params[key] : fallback);
		return { x: cell.x + part("centerX", 0) * size.width, y: cell.y + part("centerY", 0) * size.height, width: size.width * part("width", 1), height: size.height * part("height", 1) };
	}
	// What hangs over the edge isn't seen, so the new clip needn't reach that far.
	if (number("transform.rotate", 0) !== 0) return cell;
	const [left, right] = [Math.max(0, cell.x - size.width / 2), Math.min(1, cell.x + size.width / 2)];
	const [top, bottom] = [Math.max(0, cell.y - size.height / 2), Math.min(1, cell.y + size.height / 2)];
	return right > left && bottom > top ? { x: (left + right) / 2, y: (top + bottom) / 2, width: right - left, height: bottom - top } : cell;
}

const tidyCell = ({ x, y, width, height }: Cell): Cell => ({ x: round(x), y: round(y), width: round(width), height: round(height) });

export function saveTemplate({
	name,
	tracks,
	media,
	canvas,
	ticksPerSecond,
	vocabulary,
}: {
	name: string;
	/** From the bottom up, the main track first. */
	tracks: readonly SourceTrack[];
	media: ReadonlyMap<string, TemplateMedia>;
	canvas: CanvasSize;
	ticksPerSecond: number;
	vocabulary: Vocabulary;
}): SavedTemplate {
	const leftOut = new Set<string>();
	const seconds = (ticks: number) => round(ticks / ticksPerSecond);
	const effectsOf = (element: SourceElement): EffectStep[] =>
		(element.effects ?? []).flatMap(({ type, params, enabled }) => {
			const definitions = vocabulary.effect(type);
			return enabled && definitions ? [{ type, params: knownParams({ params, definitions }) }] : [];
		});
	const transitionOf = (transition: ElementTransition | undefined): PlanTransition | undefined => {
		const definitions = transition && vocabulary.transition(transition.type);
		if (!transition || !definitions) return undefined;
		return { type: transition.type, seconds: seconds(transition.duration), ...(transition.params ? { params: knownParams({ params: transition.params, definitions }) } : {}) };
	};
	const transitionsOf = (element: SourceElement) => {
		const [transitionIn, transitionOut] = [transitionOf(element.transitionIn), transitionOf(element.transitionOut)];
		return { ...(transitionIn ? { transitionIn } : {}), ...(transitionOut ? { transitionOut } : {}) };
	};

	const visible = tracks.filter(({ hidden }) => !hidden).map((track) => ({ ...track, elements: track.elements.filter(({ hidden }) => !hidden) }));
	const first = Math.min(...visible.flatMap(({ elements }) => elements.filter(({ type }) => type !== "audio").map(({ startTime }) => startTime)));

	const slots: Array<SavedSlot & { mediaId: string }> = [];
	const graphics: PlanGraphic[] = [];
	const over: TemplateFile["over"] = [];
	let [slotLane, graphicLane] = [0, 0];

	for (const track of visible) {
		const [slotsBefore, graphicsBefore] = [slots.length, graphics.length];
		for (const element of track.elements) {
			if (element.matte || element.parent) leftOut.add("links between clips");
			const times = { start: seconds(element.startTime - first), seconds: seconds(element.duration) };
			if (element.type === "video" || element.type === "image") {
				const original = element.masks?.find((mask) => !mask.limits);
				const kind = MASK_KINDS.find((known) => known === original?.type);
				if ((element.masks?.length ?? 0) > (kind ? 1 : 0)) leftOut.add("some masks");
				const mask = original && kind ? { type: kind, params: knownParams({ params: original.params as ParamValues, definitions: MASK_PARAMS }) } : undefined;
				const rectangle = mask?.type === "rectangle" && !mask.params.rotation && !mask.params.inverted ? mask : undefined;
				const source = media.get(element.mediaId ?? "");
				const place = { params: element.params, media: source, canvas };
				const cell = tidyCell(cellOf({ ...place, mask: rectangle }));
				const { strokeColor, strokeWidth, strokeAlign, feather } = rectangle?.params ?? {};
				const edge = rectangle && (Number(strokeWidth) > 0 || Number(feather) > 0) ? { type: "rectangle" as const, params: { strokeColor, strokeWidth, strokeAlign, feather } } : undefined;
				// Other masks are measured in the whole picture, so their slot is the whole picture.
				const whole = mask && !rectangle ? tidyCell(cellOf({ ...place, params: { ...element.params, "transform.rotate": 1 }, mask: undefined })) : cell;
				slots.push({
					clip: 0,
					mediaId: element.mediaId ?? "",
					lane: slotLane,
					...times,
					cell: whole,
					rotate: typeof element.params["transform.rotate"] === "number" ? element.params["transform.rotate"] : 0,
					...(edge ? { mask: edge } : mask && !rectangle ? { mask } : {}),
					look: knownParams({ params: element.params, definitions: vocabulary.clip }),
					effects: effectsOf(element),
					...transitionsOf(element),
					isMuted: Boolean(track.muted) || element.params.muted === true,
				});
			} else if (element.type === "text" || element.type === "graphic") {
				const definitions = element.type === "text" ? vocabulary.text : vocabulary.shape(element.definitionId ?? "");
				if (!definitions) {
					leftOut.add("animations from files");
					continue;
				}
				graphics.push({
					type: element.type,
					...(element.type === "graphic" ? { definitionId: element.definitionId } : {}),
					name: element.name.trim().slice(0, 200) || "Title",
					...times,
					lane: graphicLane,
					params: knownParams({ params: element.params, definitions }),
					effects: effectsOf(element),
					...transitionsOf(element),
				});
			} else if (element.type === "effect") {
				const definitions = vocabulary.effect(element.effectType ?? "");
				if (definitions && element.effectType) over.push({ type: element.effectType, params: knownParams({ params: element.params, definitions }), ...times });
			} else {
				leftOut.add(element.type === "audio" ? "music and sounds" : "stickers");
			}
		}
		if (slots.length > slotsBefore) slotLane += 1;
		if (graphics.length > graphicsBefore) graphicLane += 1;
	}

	if (slots.length === 0) throw new TemplateError("There are no photos or videos on the timeline to make places from.");
	if (slots.length > MOST_SLOTS || graphics.length > MOST_GRAPHICS) throw new TemplateError("This timeline is too big for a template.");

	// Numbered in the order they are seen, which is the order people pick clips in.
	const numbers = new Map<string, number>();
	const inOrder = [...slots].sort((a, b) => a.start - b.start || a.lane - b.lane);
	for (const { mediaId } of inOrder) if (!numbers.has(mediaId)) numbers.set(mediaId, numbers.size);
	return {
		file: {
			kind: TEMPLATE_KIND,
			version: TEMPLATE_VERSION,
			name: name.replace(/\p{Cc}/gu, " ").trim().slice(0, 80) || "My template",
			canvas: { ...canvas },
			slots: inOrder.map(({ mediaId, ...slot }) => ({ ...slot, clip: numbers.get(mediaId) ?? 0 })),
			graphics,
			over: over.slice(0, 20),
		},
		leftOut: [...leftOut],
	};
}
