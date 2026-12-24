import { EditorCore } from "@/core";
import type { MediaAsset } from "@/media/types";
import type { TProject } from "@/project/types";
import type { AudioElement, Bookmark, SceneTracks, TextElement, TScene, VideoElement } from "@/timeline";
import { mediaTime, TICKS_PER_SECOND, ZERO_MEDIA_TIME } from "@/wasm";
import type { MediaTranscript, SpokenWord } from "../types";

export const s = (seconds: number) => mediaTime({ ticks: Math.round(seconds * TICKS_PER_SECOND) });
export const seconds = (ticks: number) => Math.round((ticks / TICKS_PER_SECOND) * 1000) / 1000;
export const FRAME = TICKS_PER_SECOND / 30;

/** One word each half second, 0.3 s long, with 0.2 s of quiet between: "w0" at 0.1, "w1" at 0.6 ... */
export function speech({ text, from = 0 }: { text: string; from?: number }): MediaTranscript {
	const words = text.split(" ").map((word, index): SpokenWord => {
		const start = from + index * 0.5 + 0.1;
		const near = (value: number) => Math.round(value * 1000) / 1000;
		return {
			text: word === "_" ? "" : word,
			start: near(start),
			end: near(start + 0.3),
			before: [near(start - (index === 0 ? 0.1 : 0.2)), near(start)],
			after: [near(start + 0.3), near(start + 0.5)],
		};
	});
	return { language: "en", words, heard: [[from, from + words.length * 0.5]] };
}

export const video = (id: string, start: number, duration: number, more: Partial<VideoElement> = {}): VideoElement => ({
	id, type: "video", name: id, mediaId: "talk", startTime: s(start), duration: s(duration), trimStart: s(0), trimEnd: s(0), params: {}, ...more,
});
export const sound = (id: string, start: number, duration: number, more: { mediaId?: string; trimStart?: number; params?: AudioElement["params"] } = {}): AudioElement => ({
	id, type: "audio", sourceType: "upload", name: id, mediaId: more.mediaId ?? "music", startTime: s(start), duration: s(duration), trimStart: s(more.trimStart ?? 0), trimEnd: s(0), params: more.params ?? {},
});
export const text = (id: string, start: number, duration: number, params: TextElement["params"] = { content: id }): TextElement => ({
	id, type: "text", name: id, startTime: s(start), duration: s(duration), trimStart: s(0), trimEnd: s(0), params,
});

const base = { name: "", muted: false, hidden: false };
export const timeline = ({ main = [], titles = [], over = [], sounds = [], moreSounds = [] }: { main?: VideoElement[]; titles?: TextElement[]; over?: VideoElement[]; sounds?: AudioElement[]; moreSounds?: AudioElement[] }): SceneTracks => ({
	overlay: [
		...(titles.length ? [{ ...base, id: "titles", type: "text" as const, elements: titles }] : []),
		...(over.length ? [{ ...base, id: "over", type: "video" as const, elements: over }] : []),
	],
	main: { ...base, id: "main", type: "video", elements: main },
	audio: [sounds, moreSounds].flatMap((elements, index) => (elements.length ? [{ ...base, id: `sounds-${index}`, type: "audio" as const, elements }] : [])),
});

export const asset = (id: string, type: MediaAsset["type"], more: Partial<MediaAsset> = {}): MediaAsset => ({ id, name: id, type, file: new File([], id), duration: 60, ...more });

export const places = (elements: readonly { id: string; startTime: number; duration: number; trimStart: number }[]) =>
	elements.map(({ startTime, duration, trimStart }) => [seconds(startTime), seconds(duration), seconds(trimStart)]);

/** The real editor with a small project open. Nothing is written to disk. */
export function openProject({
	tracks,
	assets = [asset("talk", "video"), asset("music", "audio")],
	transcripts = {},
	bookmarks = [],
}: {
	tracks: SceneTracks;
	assets?: MediaAsset[];
	transcripts?: Record<string, MediaTranscript>;
	bookmarks?: Bookmark[];
}): EditorCore {
	EditorCore.reset();
	const editor = EditorCore.getInstance();
	editor.save.stop();
	editor.save.pause();
	const date = new Date(0);
	const scene: TScene = { id: "scene", name: "Main", isMain: true, tracks, bookmarks, createdAt: date, updatedAt: date };
	const project: TProject = {
		metadata: { id: "project", name: "Test", duration: ZERO_MEDIA_TIME, createdAt: date, updatedAt: date },
		scenes: [scene],
		currentSceneId: scene.id,
		settings: { fps: { numerator: 30, denominator: 1 }, canvasSize: { width: 1920, height: 1080 }, background: { type: "color", color: "#000000" } },
		version: 1,
	};
	editor.project.setActiveProject({ project: { ...project, transcripts } });
	editor.media.setAssets({ assets });
	editor.scenes.initializeScenes({ scenes: [scene], currentSceneId: scene.id });
	return editor;
}
