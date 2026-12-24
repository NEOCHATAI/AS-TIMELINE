// Changes the look of every caption at once.

import { TracksSnapshotCommand } from "@/commands";
import type { EditorCore } from "@/core";
import { TICKS_PER_SECOND } from "@/motion/resolve-motion";
import { parseWordTimings } from "@/text/animation/karaoke";
import type { SceneTracks, TextElement, TextTrack, TimelineElement } from "@/timeline";
import { generateUUID } from "@/utils/id";
import { chunkWords, timedWords, type TimedWord } from "./chunks";
import { buildCaptionElement, captionContentParams, resolveCaptionLook, type CaptionLook, type ResolvedCaptionLook } from "./insert";
import { captionStyleParams } from "./styles";

export const isCaption = (element: TimelineElement): element is TextElement =>
	element.type === "text" && ("caption.style" in element.params || /^Caption \d+$/.test(element.name));

const captionsOf = (tracks: SceneTracks) => tracks.overlay.flatMap((track) => (track.type === "text" ? track.elements.filter(isCaption) : []));

export const hasCaptions = (tracks: SceneTracks): boolean => tracks.overlay.some((track) => track.type === "text" && track.elements.some(isCaption));

/** A caption's words with their times on the timeline, in seconds. */
export function captionWords(caption: Pick<TextElement, "params" | "startTime" | "duration" | "trimStart">): TimedWord[] {
	const text = String(caption.params.content ?? "").replace(/\s+/g, " ").trim();
	const start = caption.startTime / TICKS_PER_SECOND;
	const end = start + caption.duration / TICKS_PER_SECOND;
	const zero = start - caption.trimStart / TICKS_PER_SECOND;
	const split = text.split(" ").filter(Boolean);
	const timings = parseWordTimings(caption.params["karaoke.timing"]);
	if (timings.length !== split.length) return timedWords({ text, start, end });
	return timings.map((timing, index) => ({
		text: split[index],
		start: Math.min(end, Math.max(start, zero + timing.start)),
		end: Math.min(end, Math.max(start, zero + timing.end)),
	}));
}

const linesOf = (look: ResolvedCaptionLook) => `${look.maxChars}x${look.maxLines}`;

/** True when the captions were cut for other line lengths than the look asks for. */
function needsNewBreaks({ captions, look }: { captions: readonly TextElement[]; look: ResolvedCaptionLook }): boolean {
	return captions.some(({ params }) => {
		const cutFor = params["caption.lines"];
		if (typeof cutFor === "string") return cutFor !== linesOf(look);
		const lines = String(params.content ?? "").split("\n");
		return lines.length > look.maxLines || lines.some((line) => line.length > look.maxChars);
	});
}

function restyleTrack({ track, look, canvas }: { track: TextTrack; look: ResolvedCaptionLook; canvas: { width: number; height: number } }): TextTrack {
	const captions = track.elements.filter(isCaption);
	if (captions.length === 0) return track;
	if (!needsNewBreaks({ captions, look })) {
		const elements = track.elements.map((element) =>
			isCaption(element)
				? { ...element, params: captionStyleParams({ params: { ...element.params, "caption.lines": linesOf(look) }, style: look.style, canvas, place: look.place, scale: look.scale }) }
				: element,
		);
		return { ...track, elements };
	}
	const words = captions.toSorted((a, b) => a.startTime - b.startTime).flatMap(captionWords);
	const rebuilt = chunkWords({ words, maxChars: look.maxChars, maxLines: look.maxLines }).map((caption, index): TextElement => {
		const element = buildCaptionElement({ index, caption, look, canvasSize: canvas });
		return { ...element, id: generateUUID(), params: { ...element.params, ...captionContentParams({ caption, look }) } };
	});
	// Other texts on the track stay where they are; a caption never lands on top of one.
	const others = track.elements.filter((element): boolean => !isCaption(element));
	const free = rebuilt.filter((caption) => others.every((other) => other.startTime >= caption.startTime + caption.duration || other.startTime + other.duration <= caption.startTime));
	return { ...track, elements: [...others, ...free].toSorted((a, b) => a.startTime - b.startTime) };
}

/** Applies a style to every caption in the scene as one undo step. Returns how many there are now. */
export function restyleCaptions({ editor, look }: { editor: EditorCore; look: CaptionLook }): number {
	const before = editor.scenes.getActiveScene().tracks;
	if (!hasCaptions(before)) return 0;
	const canvas = editor.project.getActive().settings.canvasSize;
	const resolved = resolveCaptionLook({ look, canvas });
	const after: SceneTracks = {
		...before,
		overlay: before.overlay.map((track) => (track.type === "text" ? restyleTrack({ track, look: resolved, canvas }) : track)),
	};
	editor.command.execute({ command: new TracksSnapshotCommand({ before, after }) });
	return captionsOf(after).length;
}

/** The look the captions have now, for showing in the panel. */
export function currentCaptionStyle(tracks: SceneTracks): string | null {
	const styles = new Set(captionsOf(tracks).map(({ params }) => params["caption.style"]));
	const [only] = styles;
	return styles.size === 1 && typeof only === "string" ? only : null;
}
