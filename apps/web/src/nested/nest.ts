// Turns clips into one clip with a timeline inside, and back. Works on plain
// data: nothing here changes the project by itself.

import { footageLength } from "@/retime";
import {
	type AudioTrack,
	type ElementRef,
	buildElementFromMedia,
	buildSeparatedAudioElement,
	calculateTotalDuration,
	type OverlayTrack,
	type SceneTracks,
	type TimelineElement,
	type TimelineTrack,
	type TScene,
	type VideoElement,
	type VideoTrack,
} from "@/timeline";
import { buildEmptyTrack } from "@/timeline/placement";
import { buildDefaultScene } from "@/timeline/scenes";
import { generateUUID } from "@/utils/id";
import { addMediaTime, type MediaTime, mediaTime, subMediaTime, ZERO_MEDIA_TIME } from "@/wasm";
import { cutToRange } from "./cut";
import { allElements, mediaIdOfScene, sceneInClip } from "./media";

export interface Nested {
	/** The new timeline. */
	scene: TScene;
	/** The timeline the clips came from, with one clip in their place. */
	tracks: SceneTracks;
	clip: ElementRef;
}

type Kind = NonNullable<TScene["kind"]>;

/** Changes the clips of every track, whatever its type. */
export function mapTracks(tracks: SceneTracks, change: (elements: TimelineElement[], track: TimelineTrack) => TimelineElement[]): SceneTracks {
	const apply = <TTrack extends TimelineTrack>(track: TTrack): TTrack => ({ ...track, elements: change(track.elements as TimelineElement[], track) as TTrack["elements"] });
	return { overlay: tracks.overlay.map(apply), main: apply(tracks.main), audio: tracks.audio.map(apply) };
}

export const endOf = ({ startTime, duration }: TimelineElement): MediaTime => addMediaTime({ a: startTime, b: duration });

const earliest = (times: MediaTime[]) => times.reduce((a, b) => (b < a ? b : a));

export function buildSceneOf({ name, kind, tracks }: { name: string; kind: Kind; tracks: SceneTracks }): TScene {
	return { ...buildDefaultScene({ name, isMain: false }), kind, tracks };
}

/** Puts one clip of `scene` where the `replaced` clips were, on the lowest of their tracks that has room. */
export function replaceWithClip({
	tracks,
	replaced,
	scene,
	startTime,
	change,
}: {
	tracks: SceneTracks;
	replaced: ReadonlySet<string>;
	scene: TScene;
	startTime: MediaTime;
	change?: Partial<VideoElement>;
}): Nested {
	const duration = calculateTotalDuration({ tracks: scene.tracks });
	const built = buildElementFromMedia({ mediaId: mediaIdOfScene(scene.id), mediaType: "video", name: scene.name, duration, startTime });
	const clip = { ...built, ...change, id: generateUUID() } as VideoElement;
	const isReplaced = ({ id }: TimelineElement) => replaced.has(id);
	const left = mapTracks(tracks, (elements) => elements.filter((element) => !isReplaced(element)));
	const hasRoom = (track: VideoTrack) => track.elements.every((element) => element.startTime >= endOf(clip) || endOf(element) <= startTime);
	const place = (trackId: string): Nested => ({
		scene,
		tracks: mapTracks(left, (elements, track) => (track.id === trackId ? [...elements, clip].toSorted((a, b) => a.startTime - b.startTime) : elements)),
		clip: { trackId, elementId: clip.id },
	});
	const isOnMain = tracks.main.elements.some(isReplaced) || (replaced.size === 0 && tracks.main.elements.length === 0);
	if (isOnMain && hasRoom(left.main)) return place(tracks.main.id);
	// Tracks are listed from the top, so the last one is the lowest.
	const lowest = tracks.overlay.findLastIndex((track) => track.type === "video" && (track.elements as TimelineElement[]).some(isReplaced));
	const candidate = left.overlay[lowest];
	if (candidate?.type === "video" && hasRoom(candidate)) return place(candidate.id);
	const added: VideoTrack = { ...buildEmptyTrack({ id: generateUUID(), type: "video" }), elements: [clip] };
	const at = tracks.main.elements.some(isReplaced) ? left.overlay.length : Math.max(0, tracks.overlay.findLastIndex((track) => (track.elements as TimelineElement[]).some(isReplaced)));
	return { scene, tracks: { ...left, overlay: left.overlay.toSpliced(at, 0, added) }, clip: { trackId: added.id, elementId: clip.id } };
}

/** Moves clips into a timeline of their own. Null without any picture among them. */
export function nestClips({ tracks, elementIds, name }: { tracks: SceneTracks; elementIds: ReadonlySet<string>; name: string }): Nested | null {
	const chosen = allElements(tracks).filter(({ id }) => elementIds.has(id));
	if (!chosen.some(({ type }) => type !== "audio" && type !== "effect")) return null;
	const start = earliest(chosen.map(({ startTime }) => startTime));
	const moved = mapTracks(tracks, (elements) =>
		elements.filter(({ id }) => elementIds.has(id)).map((element) => ({ ...element, startTime: subMediaTime({ a: element.startTime, b: start }) })),
	);
	const isUsed = ({ elements }: TimelineTrack) => elements.length > 0;
	const renamed = <TTrack extends TimelineTrack>(track: TTrack): TTrack => ({ ...track, id: generateUUID() });
	const overlay = moved.overlay.filter(isUsed).map(renamed);
	let main = renamed(moved.main);
	const lowest = overlay.at(-1);
	if (!isUsed(main) && lowest?.type === "video") {
		main = { ...lowest, name: main.name };
		overlay.pop();
	}
	// The mixer's master belongs to the timeline around it, which still has it.
	const scene = buildSceneOf({ name, kind: "compound", tracks: { overlay, main: { ...main, masterVolumeDb: undefined }, audio: moved.audio.filter(isUsed).map(renamed) } });
	return replaceWithClip({ tracks, replaced: elementIds, scene, startTime: start });
}

/** What a clip's timeline shows and plays, as clips to put in its place. */
function contentsOf({ clip, inside, isMulticam }: { clip: VideoElement; inside: SceneTracks; isMulticam: boolean }): SceneTracks {
	const pictures = [...inside.overlay, inside.main];
	const angle = isMulticam ? pictures.find(({ id }) => id === (clip.angle ?? inside.main.id)) : undefined;
	if (!angle || angle.type !== "video") {
		const isShown = ({ hidden }: { hidden: boolean }) => !hidden;
		return { overlay: inside.overlay.filter(isShown), main: isShown(inside.main) ? inside.main : { ...inside.main, elements: [] }, audio: inside.audio };
	}
	// The sound stays on whichever cameras it came from.
	const heard = pictures.filter((track): track is VideoTrack => track.type === "video" && track !== angle && !track.muted);
	const sound = heard.map(
		(track): AudioTrack => ({
			...buildEmptyTrack({ id: track.id, type: "audio" }),
			volumeDb: track.volumeDb,
			pan: track.pan,
			elements: track.elements.flatMap((element) => (element.type === "video" ? [{ ...buildSeparatedAudioElement({ sourceElement: element }), id: element.id }] : [])),
		}),
	);
	return { overlay: [], main: angle, audio: [...sound, ...inside.audio] };
}

/** Puts the clips inside a clip back on the timeline around it. */
export function breakApart({
	tracks,
	clip: { trackId, elementId },
	inside,
	isMulticam,
}: {
	tracks: SceneTracks;
	clip: ElementRef;
	inside: SceneTracks;
	isMulticam: boolean;
}): { tracks: SceneTracks; clips: ElementRef[] } {
	const clip = allElements(tracks).find(({ id }) => id === elementId);
	if (clip?.type !== "video") throw new Error("Pick a compound clip first.");
	const { retime } = clip;
	if (retime && (retime.rate !== 1 || retime.curve || retime.reverse)) throw new Error("Set this clip's speed back to normal first.");
	const from = clip.trimStart;
	const to = addMediaTime({ a: from, b: clip.duration });
	const shift = subMediaTime({ a: clip.startTime, b: from });
	const clips: ElementRef[] = [];
	const contents = mapTracks(contentsOf({ clip, inside, isMulticam }), (elements) =>
		elements.flatMap((element) => {
			const part = cutToRange({ element, from, to });
			return part ? [{ ...part, id: generateUUID(), startTime: addMediaTime({ a: part.startTime, b: shift }) }] : [];
		}),
	);
	const placed = <TTrack extends TimelineTrack>(track: TTrack, id = generateUUID()): TTrack => {
		clips.push(...track.elements.map((element) => ({ trackId: id, elementId: element.id })));
		return { ...track, id };
	};
	const isUsed = ({ elements }: TimelineTrack) => elements.length > 0;
	const overlay: OverlayTrack[] = contents.overlay.filter(isUsed).map((track) => placed(track));
	const audio = contents.audio.filter(isUsed).map((track) => placed(track));
	const own = placed(contents.main, trackId).elements;
	const left = mapTracks(tracks, (elements, track) =>
		track.id === trackId ? [...elements.filter(({ id }) => id !== elementId), ...own].toSorted((a, b) => a.startTime - b.startTime) : elements,
	);
	const at = left.overlay.findIndex(({ id }) => id === trackId);
	return { tracks: { ...left, overlay: left.overlay.toSpliced(at < 0 ? left.overlay.length : at, 0, ...overlay), audio: [...left.audio, ...audio] }, clips };
}

/** A timeline that got longer or shorter leaves its clips as they are, with more or less left to pull out. */
export function fitClipsOf({ scenes, sceneId }: { scenes: TScene[]; sceneId: string }): TScene[] {
	const inside = scenes.find(({ id }) => id === sceneId);
	if (!inside) return scenes;
	const length = calculateTotalDuration({ tracks: inside.tracks });
	const isOff = (element: TimelineElement) => sceneInClip(element) === sceneId && Math.abs(footageLength(element) - length) > 1;
	if (!scenes.some(({ tracks }) => allElements(tracks).some(isOff))) return scenes;
	const fit = (element: TimelineElement): TimelineElement => {
		if (!isOff(element)) return element;
		// Played backwards, a clip counts its trims from the end of the footage.
		const end = "retime" in element && element.retime?.reverse ? "trimStart" : "trimEnd";
		return { ...element, [end]: mediaTime({ ticks: Math.max(ZERO_MEDIA_TIME, Math.round(element[end] + length - footageLength(element))) }) };
	};
	return scenes.map((scene) => (allElements(scene.tracks).some(isOff) ? { ...scene, tracks: mapTracks(scene.tracks, (elements) => elements.map(fit)) } : scene));
}

/** The scenes that have a scene as a clip. */
export const usersOf = ({ scenes, sceneId }: { scenes: readonly TScene[]; sceneId: string }): TScene[] =>
	scenes.filter(({ tracks }) => allElements(tracks).some((element) => sceneInClip(element) === sceneId));

/** The next free name, such as "Compound 3". */
export function freeName({ scenes, base }: { scenes: readonly TScene[]; base: string }): string {
	const names = new Set(scenes.map(({ name }) => name));
	let number = 1;
	while (names.has(`${base} ${number}`)) number++;
	return `${base} ${number}`;
}

/** Cameras (and recorders) filming the same thing, one track each, `starts` apart. */
export function buildMulticam({
	tracks,
	clips,
	starts,
	name,
}: {
	tracks: SceneTracks;
	clips: TimelineElement[];
	/** When each clip begins, on one shared clock. */
	starts: MediaTime[];
	name: string;
}): Nested {
	const first = earliest(starts);
	const placed = clips.map((clip, index) => ({ ...clip, startTime: subMediaTime({ a: starts[index], b: first }), transitionIn: undefined, transitionOut: undefined }));
	const recorders = placed.filter((clip) => clip.type === "audio");
	const [main, ...others] = placed
		.filter((clip) => clip.type === "video")
		.map((clip, index): VideoTrack => ({
			...buildEmptyTrack({ id: generateUUID(), type: "video", name: `Camera ${index + 1}` }),
			elements: [clip],
			// One microphone is heard throughout, so changing the camera never changes the sound.
			muted: index > 0 || recorders.length > 0,
		}));
	const audio = recorders.map((clip): AudioTrack => ({ ...buildEmptyTrack({ id: generateUUID(), type: "audio" }), elements: [clip] }));
	const scene = buildSceneOf({ name, kind: "multicam", tracks: { overlay: others.toReversed(), main, audio } });
	// The first clip stays where it was on the timeline, as far as there is room before it.
	const startTime = mediaTime({ ticks: Math.max(ZERO_MEDIA_TIME, clips[0].startTime - (starts[0] - first)) });
	return replaceWithClip({ tracks, replaced: new Set(clips.map(({ id }) => id)), scene, startTime, change: { angle: main.id } });
}

/** A multicam timeline's cameras, first one first. */
export const camerasOf = (tracks: SceneTracks): VideoTrack[] => [tracks.main, ...tracks.overlay.filter((track): track is VideoTrack => track.type === "video").toReversed()];
