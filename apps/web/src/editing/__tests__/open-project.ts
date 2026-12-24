import { EditorCore } from "@/core";
import type { MediaAsset } from "@/media/types";
import type { TProject } from "@/project/types";
import { getSourceTimeAtClipTime } from "@/retime";
import type {
	AudioElement,
	AudioTrack,
	ImageElement,
	OverlayTrack,
	RetimableElement,
	SceneTracks,
	TextElement,
	TimelineElement,
	TScene,
	VideoElement,
	VideoTrack,
} from "@/timeline";
import { mediaTime, roundMediaTime, TICKS_PER_SECOND, ZERO_MEDIA_TIME } from "@/wasm";

export const at = (seconds: number) => mediaTime({ ticks: Math.round(seconds * TICKS_PER_SECOND) });
export const seconds = (time: number) => Math.round((time / TICKS_PER_SECOND) * 1000) / 1000;
export const FPS = { numerator: 30, denominator: 1 };

const span = (start: number, length: number) => ({ startTime: at(start), duration: at(length) });

/** A clip of a file `file` seconds long, showing it from `from` seconds as it is played. */
export function video(
	id: string,
	start: number,
	length: number,
	{ from = 0, file = 60, ...rest }: { from?: number; file?: number } & Partial<VideoElement> = {},
): VideoElement {
	const shown = getSourceTimeAtClipTime({ clipTime: at(length), retime: rest.retime });
	return {
		id,
		type: "video",
		name: id,
		mediaId: "film",
		...span(start, length),
		trimStart: at(from),
		trimEnd: roundMediaTime({ time: at(file) - at(from) - shown }),
		sourceDuration: at(file),
		params: {},
		...rest,
	};
}

export function sound(id: string, start: number, length: number, rest: Partial<AudioElement> = {}): AudioElement {
	const { id: _, type: __, mediaId, ...clip } = video(id, start, length);
	return { id, ...clip, type: "audio", sourceType: "upload", mediaId, params: {}, ...rest } as AudioElement;
}

export const title = (id: string, start: number, length: number, rest: Partial<TextElement> = {}): TextElement => ({
	id,
	type: "text",
	name: id,
	...span(start, length),
	trimStart: at(0),
	trimEnd: at(0),
	params: { content: id },
	...rest,
});

export const picture = (id: string, start: number, length: number, rest: Partial<ImageElement> = {}): ImageElement => ({
	id,
	type: "image",
	name: id,
	mediaId: "photo",
	...span(start, length),
	trimStart: at(0),
	trimEnd: at(0),
	params: {},
	...rest,
});

export const scene = ({
	main = [],
	video: over,
	text,
	audio,
}: {
	main?: VideoTrack["elements"];
	video?: VideoTrack["elements"];
	text?: TextElement[];
	audio?: AudioElement[];
}): SceneTracks => {
	const overlay: OverlayTrack[] = [];
	if (text) overlay.push({ id: "titles", name: "Text", type: "text", hidden: false, elements: text });
	if (over) overlay.push({ id: "over", name: "Video", type: "video", muted: false, hidden: false, elements: over });
	const sounds: AudioTrack[] = audio ? [{ id: "sound", name: "Sound", type: "audio", muted: false, elements: audio }] : [];
	return {
		overlay,
		main: { id: "main", name: "Main", type: "video", muted: false, hidden: false, elements: main },
		audio: sounds,
	};
};

/** The real editor with a small project open. Nothing is written to disk. */
export function openProject({ tracks = scene({}), assets = [] }: { tracks?: SceneTracks; assets?: MediaAsset[] } = {}): EditorCore {
	EditorCore.reset();
	const editor = EditorCore.getInstance();
	editor.save.stop();
	editor.save.pause();
	const date = new Date(0);
	const main: TScene = { id: "scene", name: "Main", isMain: true, tracks, bookmarks: [], createdAt: date, updatedAt: date };
	const project: TProject = {
		metadata: { id: "project", name: "Test", duration: ZERO_MEDIA_TIME, createdAt: date, updatedAt: date },
		scenes: [main],
		currentSceneId: main.id,
		settings: { fps: FPS, canvasSize: { width: 1920, height: 1080 }, background: { type: "color", color: "#000000" } },
		version: 1,
	};
	editor.project.setActiveProject({ project });
	editor.media.setAssets({ assets });
	editor.scenes.initializeScenes({ scenes: [main], currentSceneId: main.id });
	return editor;
}

export const elementsOf = (tracks: SceneTracks): TimelineElement[] =>
	[...tracks.overlay, tracks.main, ...tracks.audio].flatMap((track) => track.elements as TimelineElement[]);

/** Every clip as [start, end] in seconds. */
export const layout = (tracks: SceneTracks): Record<string, [number, number]> =>
	Object.fromEntries(
		elementsOf(tracks).map(({ id, startTime, duration }) => [id, [seconds(startTime), seconds(startTime + duration)] as [number, number]]),
	);

/** How far a clip's trims and what it shows are from adding up to its file, in ticks. */
export function drift(element: RetimableElement): number {
	const shown = getSourceTimeAtClipTime({ clipTime: element.duration, retime: element.retime });
	return Math.abs(element.trimStart + shown + element.trimEnd - (element.sourceDuration ?? 0));
}