// Fills a saved template with other clips, on a canvas that may have another shape.

import type { ParamValues } from "@/params";
import { placeInCell } from "../fit";
import { MOST_CLIPS } from "../layout";
import { pickPart, snapToBeat, usableSeconds } from "../timing";
import { type CanvasSize, type Plan, type PlanClip, type PlanGraphic, TemplateError, type TemplateMedia } from "../types";
import type { SavedSlot, TemplateFile } from "./format";

const NEAR = 1e-4;

interface Stretch {
	/** On the template's clock. */
	from: number;
	until: number;
	/** On the clock of the finished edit. */
	start: number;
	end: number;
}

/**
 * The template's cuts moved to beats, and shots shortened where a video is too
 * short for them. Titles move along with the shot they belong to.
 */
function retime({ slots, mediaFor, beats }: { slots: readonly SavedSlot[]; mediaFor: (slot: SavedSlot) => TemplateMedia; beats: readonly number[] }): (time: number) => number {
	const lowest = Math.min(...slots.map(({ lane }) => lane));
	const cuts = [...new Set([0, ...slots.filter(({ lane }) => lane === lowest).flatMap(({ start, seconds }) => [start, start + seconds]), ...slots.map(({ start, seconds }) => start + seconds)])].sort((a, b) => a - b).filter((cut, index, all) => index === 0 || cut - all[index - 1] > NEAR);
	const stretches: Stretch[] = [];
	let start = 0;
	for (let index = 1; index < cuts.length; index++) {
		const [from, until] = [cuts[index - 1], cuts[index]];
		const room = Math.min(
			...slots
				.filter((slot) => slot.start < until - NEAR && slot.start + slot.seconds > from + NEAR)
				.map((slot) => {
					const { type, seconds } = mediaFor(slot);
					return type === "video" && seconds ? usableSeconds(seconds) / slot.seconds : Number.POSITIVE_INFINITY;
				}),
		);
		const end = snapToBeat({ from: start, seconds: until - from, longest: (until - from) * room, beats });
		stretches.push({ from, until, start, end });
		start = end;
	}
	return (time) => {
		const stretch = stretches.find(({ until }) => time <= until + NEAR);
		if (!stretch) return time - cuts[cuts.length - 1] + start;
		return stretch.start + ((time - stretch.from) / (stretch.until - stretch.from)) * (stretch.end - stretch.start);
	};
}

const PIXELS = ["letterSpacing", "background.offsetX", "background.offsetY"];

/** Texts and shapes keep their place and their size compared to the picture. */
export function refitGraphic({ graphic, from, to }: { graphic: PlanGraphic; from: CanvasSize; to: CanvasSize }): ParamValues {
	const { params } = graphic;
	if (from.width === to.width && from.height === to.height) return params;
	const size = Math.min(to.width / from.width, to.height / from.height);
	const scaled = { ...params };
	const change = (key: string, by: number) => {
		const value = params[key];
		if (typeof value === "number") scaled[key] = Math.round(value * by * 10_000) / 10_000;
	};
	change("transform.positionX", to.width / from.width);
	change("transform.positionY", to.height / from.height);
	if (graphic.type === "text") {
		// Font sizes are measured in the canvas's height, box padding in the font size.
		change("fontSize", (size * from.height) / to.height);
		for (const key of ["background.paddingX", "background.paddingY"]) change(key, to.height / from.height);
		for (const key of PIXELS) change(key, size);
		change("textBox.width", to.width / from.width);
		return scaled;
	}
	// Shapes are measured in the canvas's short side. One that reached across the canvas still does.
	const short = { from: Math.min(from.width, from.height), to: Math.min(to.width, to.height) };
	const scaleOf = (key: string) => (typeof params[key] === "number" ? Math.abs(params[key]) : 1);
	const reaches = { x: scaleOf("transform.scaleX") * short.from >= from.width * 0.98, y: scaleOf("transform.scaleY") * short.from >= from.height * 0.98 };
	change("transform.scaleX", ((reaches.x ? to.width / from.width : size) * short.from) / short.to);
	change("transform.scaleY", ((reaches.y ? to.height / from.height : size) * short.from) / short.to);
	return scaled;
}

export function layoutSaved({ file, media, canvas, beats = [] }: { file: TemplateFile; media: readonly TemplateMedia[]; canvas: CanvasSize; beats?: readonly number[] }): Plan {
	if (media.length === 0) throw new TemplateError("Pick at least one photo or video.");
	if (media.length > MOST_CLIPS) throw new TemplateError(`Pick at most ${MOST_CLIPS} photos and videos.`);
	const places = Math.max(...file.slots.map(({ clip }) => clip)) + 1;
	const length = Math.max(...file.slots.map(({ start, seconds }) => start + seconds));
	// More clips than places: the pattern of shots goes on until every clip was seen.
	const rounds = Math.max(1, Math.ceil(media.length / places));
	const slots = Array.from({ length: rounds }, (_, round) => file.slots.map((slot) => ({ ...slot, clip: slot.clip + round * places, start: slot.start + round * length })))
		.flat()
		.filter(({ clip }) => clip < Math.max(places, media.length));
	const end = Math.max(...slots.map(({ start, seconds }) => start + seconds));
	const mediaFor = (slot: SavedSlot) => media[slot.clip % media.length];
	const at = retime({ slots, mediaFor, beats });

	const uses = new Map<string, number>();
	for (const slot of slots) uses.set(mediaFor(slot).id, (uses.get(mediaFor(slot).id) ?? 0) + 1);
	const used = new Map<string, number>();
	const clips = slots.map((slot): PlanClip => {
		const source = mediaFor(slot);
		const start = at(slot.start);
		const seconds = at(slot.start + slot.seconds) - start;
		const use = used.get(source.id) ?? 0;
		used.set(source.id, use + 1);
		const { params, mask } = placeInCell({ media: source, canvas, frame: { cell: slot.cell, rotate: slot.rotate, mask: slot.mask } });
		return {
			media: source,
			lane: slot.lane,
			start,
			seconds,
			from: source.type === "video" && source.seconds ? pickPart({ length: source.seconds, seconds, use, uses: uses.get(source.id) ?? 1 }) : 0,
			params: { ...slot.look, ...params },
			mask,
			effects: slot.effects,
			transitionIn: slot.transitionIn,
			transitionOut: slot.transitionOut,
			isMuted: slot.isMuted,
		};
	});

	/** Titles that come after the last clip still do when there are more clips. */
	const place = (start: number, seconds: number) => {
		const moved = start >= length - NEAR ? start - length + end : start;
		const from = at(moved);
		return { start: from, seconds: Math.max(0.1, at(moved + seconds) - from) };
	};
	const graphics = file.graphics.map((graphic) => ({ ...graphic, ...place(graphic.start, graphic.seconds), params: refitGraphic({ graphic, from: file.canvas, to: canvas }) }));
	const over = file.over.map((step) => {
		const coversAll = step.start + step.seconds >= length - NEAR;
		return { ...step, ...place(step.start, coversAll ? Math.max(step.seconds, end - step.start) : step.seconds) };
	});
	const seconds = Math.max(...[...clips, ...graphics].map((item) => item.start + item.seconds));
	return { seconds, clips, titles: [], graphics, over };
}
