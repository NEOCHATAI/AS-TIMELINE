import type { EditorCore } from "@/core";
import {
	AddTrackCommand,
	BatchCommand,
	InsertElementCommand,
} from "@/commands";
import { formatWordTimings } from "@/text/animation/karaoke";
import type { CreateTextElement } from "@/timeline";
import { buildTextElement } from "@/timeline/element-utils";
import { mediaTimeFromSeconds, subMediaTime } from "@/wasm";
import { buildSubtitleTextElement } from "./build-subtitle-text-element";
import { chunkWords, timedWords, type CaptionText, type TimedWord } from "./chunks";
import { captionStyleParams, fittingChars, getCaptionStyle, type CaptionPlace, type CaptionStyle } from "./styles";
import type { SubtitleCue } from "./types";

export interface CaptionLook {
	styleId: string;
	place?: CaptionPlace;
	/** 1 is the style's own size. */
	scale?: number;
	maxChars?: number;
	maxLines?: number;
}

export interface ResolvedCaptionLook {
	style: CaptionStyle;
	place: CaptionPlace;
	scale: number;
	maxChars: number;
	maxLines: number;
}

export function resolveCaptionLook({
	look: { styleId, place, scale = 1, maxChars, maxLines },
	canvas,
}: {
	look: CaptionLook;
	canvas: { width: number; height: number };
}): ResolvedCaptionLook {
	const style = getCaptionStyle(styleId);
	if (!style) throw new Error(`There is no caption style called "${styleId}".`);
	const size = Math.min(3, Math.max(0.3, scale));
	return {
		style,
		place: place ?? style.place,
		scale: size,
		maxChars: fittingChars({ style, canvas, scale: size, maxChars: Math.round(Math.min(120, Math.max(4, maxChars ?? style.maxChars))) }),
		maxLines: Math.round(Math.min(6, Math.max(1, maxLines ?? style.maxLines))),
	};
}

const timingOf = ({ words, startTime }: { words: readonly TimedWord[]; startTime: number }) =>
	formatWordTimings(words.map(({ start, end }) => ({ start: Math.max(0, start - startTime), end: Math.max(0, end - startTime) })));

/** Settings that describe the caption itself rather than how it looks. */
export function captionContentParams({ caption, look }: { caption: CaptionText; look: ResolvedCaptionLook }) {
	return {
		content: caption.text,
		"karaoke.timing": timingOf(caption),
		"caption.lines": `${look.maxChars}x${look.maxLines}`,
	};
}

export function buildCaptionElement({
	index,
	caption,
	look,
	canvasSize,
}: {
	index: number;
	caption: CaptionText;
	look: ResolvedCaptionLook;
	canvasSize: { width: number; height: number };
}): CreateTextElement {
	const startTime = mediaTimeFromSeconds({ seconds: caption.startTime });
	const element = buildTextElement({
		raw: {
			name: `Caption ${index + 1}`,
			// From the rounded ends, so neighbouring captions never overlap by a tick.
			duration: subMediaTime({ a: mediaTimeFromSeconds({ seconds: caption.startTime + caption.duration }), b: startTime }),
		},
		startTime,
	}) as CreateTextElement;
	const params = { ...element.params, ...captionContentParams({ caption, look }) };
	return { ...element, params: captionStyleParams({ params, style: look.style, canvas: canvasSize, place: look.place, scale: look.scale }) };
}

const fits = ({ text, maxChars, maxLines }: { text: string; maxChars: number; maxLines: number }) => {
	const lines = text.split("\n");
	return lines.length <= maxLines && lines.every((line) => line.length <= maxChars);
};

/** A cue from a file keeps its own breaks when it fits, and is split when it doesn't. */
export function fitCue({ cue, maxChars, maxLines }: { cue: SubtitleCue; maxChars: number; maxLines: number }): CaptionText[] {
	const text = cue.text.replace(/\r/g, "").trim();
	const words = timedWords({ text, start: cue.startTime, end: cue.startTime + cue.duration, words: cue.words });
	if (words.length === 0) return [];
	if (fits({ text, maxChars, maxLines })) return [{ text, startTime: cue.startTime, duration: cue.duration, words }];
	const chunks = chunkWords({ words, maxChars, maxLines });
	const last = chunks[chunks.length - 1];
	return [...chunks.slice(0, -1), { ...last, duration: Math.max(0.05, cue.startTime + cue.duration - last.startTime) }];
}

/** Adds captions on a text track of their own, as one undo step. Returns the track. */
export function insertCaptionChunksAsTextTrack({
	editor,
	captions,
	look,
}: {
	editor: EditorCore;
	captions: SubtitleCue[];
	/** Without one, captions keep the plain look or the one their file gives them. */
	look?: CaptionLook;
}): string | null {
	if (captions.length === 0) {
		return null;
	}

	const addTrackCommand = new AddTrackCommand({ type: "text", index: 0 });
	const trackId = addTrackCommand.getTrackId();
	const canvasSize = editor.project.getActive().settings.canvasSize;
	const elements = look
		? buildStyledCaptions({ captions, look: resolveCaptionLook({ look, canvas: canvasSize }), canvasSize })
		: captions.map((caption, index) => withTiming({ element: buildSubtitleTextElement({ index, caption, canvasSize }), caption }));
	if (elements.length === 0) return null;
	editor.command.execute({
		command: new BatchCommand([
			addTrackCommand,
			...elements.map((element) => new InsertElementCommand({ placement: { mode: "explicit", trackId }, element })),
		]),
	});

	return trackId;
}

function buildStyledCaptions({
	captions,
	look,
	canvasSize,
}: {
	captions: SubtitleCue[];
	look: ResolvedCaptionLook;
	canvasSize: { width: number; height: number };
}): CreateTextElement[] {
	return captions
		.flatMap((cue) => fitCue({ cue, maxChars: look.maxChars, maxLines: look.maxLines }))
		.map((caption, index) => buildCaptionElement({ index, caption, look, canvasSize }));
}

function withTiming({ element, caption }: { element: CreateTextElement; caption: SubtitleCue }): CreateTextElement {
	if (!caption.words?.length) return element;
	return { ...element, params: { ...element.params, "karaoke.timing": timingOf({ words: caption.words, startTime: caption.startTime }) } };
}
