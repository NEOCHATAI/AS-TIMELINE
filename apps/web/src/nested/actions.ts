import { ReplaceScenesCommand } from "@/commands/scene/replace-scenes";
import { TracksSnapshotCommand } from "@/commands/timeline/tracks-snapshot";
import type { EditorCore } from "@/core";
import { buildMixPlan } from "@/audio-fx/engine/plan";
import { renderPlan } from "@/audio-fx/engine/render";
import type { MediaAsset } from "@/media/types";
import { getFileTimeAtClipTime } from "@/retime";
import { type AudioElement, calculateTotalDuration, type ElementRef, type TimelineElement, type TScene, type VideoElement } from "@/timeline";
import { findOffset } from "@/tracking";
import { generateUUID } from "@/utils/id";
import { type MediaTime, mediaTime, minMediaTime, TICKS_PER_SECOND, ZERO_MEDIA_TIME } from "@/wasm";
import { cutToRange } from "./cut";
import { allElements, hasInside, sceneInClip } from "./media";
import { breakApart, buildMulticam, camerasOf, endOf, freeName, mapTracks, type Nested, nestClips, replaceWithClip, usersOf } from "./nest";
import { type Step, useTrailStore } from "./trail-store";

/** Enough to tell where two recordings of one event overlap. */
const SYNC_RATE = 8_000;
const SYNC_SECONDS = 20 * 60;
const LEAST_CONFIDENCE = 0.4;

const refKey = ({ elementId }: ElementRef) => elementId;

function place({ editor, nested }: { editor: EditorCore; nested: Nested }): ElementRef {
	const before = editor.scenes.getScenes();
	const active = editor.scenes.getActiveScene();
	const after = [...before.map((scene) => (scene.id === active.id ? { ...scene, tracks: nested.tracks } : scene)), nested.scene];
	editor.command.execute({ command: new ReplaceScenesCommand({ before, after, selected: [nested.clip] }), ripple: false });
	return nested.clip;
}

/** Makes one clip of several, with a timeline of its own inside. */
export function makeCompound({ editor, clips, name }: { editor: EditorCore; clips: ElementRef[]; name?: string }): ElementRef {
	const scenes = editor.scenes.getScenes();
	const nested = nestClips({
		tracks: editor.scenes.getActiveScene().tracks,
		elementIds: new Set(clips.map(refKey)),
		name: name ?? freeName({ scenes, base: "Compound" }),
	});
	if (!nested) throw new Error("Pick at least one clip with a picture, text or a shape.");
	return place({ editor, nested });
}

export function clipAt({ editor, clip }: { editor: EditorCore; clip: ElementRef }): TimelineElement | undefined {
	return allElements(editor.scenes.getActiveScene().tracks).find(({ id }) => id === clip.elementId);
}

export function nestedIn({ editor, element }: { editor: EditorCore; element: TimelineElement | undefined }): NonNullable<MediaAsset["nested"]> | null {
	if (!element || !("mediaId" in element)) return null;
	return editor.media.getAssets().find(({ id }) => id === element.mediaId)?.nested ?? null;
}

/** Puts the clips of a compound clip back. Says whether looks set on the clip itself went with it. */
export function breakCompound({ editor, clip }: { editor: EditorCore; clip: ElementRef }): { clips: ElementRef[]; hadLook: boolean } {
	const element = clipAt({ editor, clip });
	const nested = nestedIn({ editor, element });
	if (element?.type !== "video" || !nested) throw new Error("Pick a compound clip first.");
	const { tracks } = editor.scenes.getActiveScene();
	const apart = breakApart({ tracks, clip, inside: nested.tracks, isMulticam: nested.isMulticam });
	const before = editor.scenes.getScenes();
	const active = editor.scenes.getActiveScene().id;
	let after = before.map((scene) => (scene.id === active ? { ...scene, tracks: apart.tracks } : scene));
	const isUsed = after.some(({ tracks: used }) => allElements(used).some((other) => sceneInClip(other) === nested.sceneId));
	// Its timeline goes too, once no clip shows it. Undo brings both back.
	if (!isUsed) after = after.filter((scene) => scene.id !== nested.sceneId || !scene.kind);
	editor.command.execute({ command: new ReplaceScenesCommand({ before, after, selected: apart.clips }), ripple: false });
	return { clips: apart.clips, hadLook: (element.effects?.length ?? 0) + (element.masks?.length ?? 0) > 0 };
}

/** Shows the timeline inside a clip, at the moment the playhead is at. */
export function openClip({ editor, clip }: { editor: EditorCore; clip: ElementRef }): boolean {
	const element = clipAt({ editor, clip });
	const into = element && sceneInClip(element);
	if (!element || !into || !("trimEnd" in element)) return false;
	const from = editor.scenes.getActiveScene().id;
	const time = editor.playback.getCurrentTime();
	const isInside = time >= element.startTime && time < endOf(element);
	const footage = { ...element, retime: "retime" in element ? element.retime : undefined };
	const at = getFileTimeAtClipTime({ footage, clipTime: isInside ? time - element.startTime : 0 });
	editor.playback.pause();
	editor.scenes.show({ sceneId: into });
	const { steps } = useTrailStore.getState();
	useTrailStore.setState({ steps: [...(steps.at(-1)?.into === from ? steps : []), { from, into, time }] });
	seek({ editor, time: mediaTime({ ticks: Math.max(0, Math.round(at)) }) });
	return true;
}

/** The timeline that has the one on screen as a clip. */
export function timelineAround({ scenes, sceneId, steps }: { scenes: TScene[]; sceneId: string; steps: readonly Step[] }): TScene | null {
	const step = steps.at(-1);
	const known = step?.into === sceneId ? scenes.find(({ id }) => id === step.from) : undefined;
	return known ?? usersOf({ scenes, sceneId })[0] ?? null;
}

export function goBack({ editor }: { editor: EditorCore }): boolean {
	const sceneId = editor.scenes.getActiveScene().id;
	const { steps } = useTrailStore.getState();
	const around = timelineAround({ scenes: editor.scenes.getScenes(), sceneId, steps });
	if (!around) return false;
	const step = steps.at(-1)?.into === sceneId ? steps.at(-1) : undefined;
	editor.playback.pause();
	editor.scenes.show({ sceneId: around.id });
	useTrailStore.setState({ steps: step ? steps.slice(0, -1) : [] });
	seek({ editor, time: step?.time ?? ZERO_MEDIA_TIME });
	return true;
}

function seek({ editor, time }: { editor: EditorCore; time: MediaTime }): void {
	const { tracks } = editor.scenes.getActiveScene();
	editor.playback.seek({ time: minMediaTime({ a: time, b: calculateTotalDuration({ tracks }) }) });
}

/** Adds another timeline of the project as a clip at the playhead. */
export function insertTimeline({ editor, sceneId }: { editor: EditorCore; sceneId: string }): ElementRef {
	const scenes = editor.scenes.getScenes();
	const active = editor.scenes.getActiveScene();
	if (hasInside({ scenes, sceneId, searched: active.id })) throw new Error("A timeline can't be inside itself.");
	const scene = scenes.find(({ id }) => id === sceneId);
	if (!scene || calculateTotalDuration({ tracks: scene.tracks }) === 0) throw new Error("That timeline is empty.");
	if (scene.isMain) throw new Error("The main timeline can't be a clip of another one.");
	const isEmpty = calculateTotalDuration({ tracks: active.tracks }) === 0;
	const startTime = isEmpty ? ZERO_MEDIA_TIME : editor.playback.getCurrentTime();
	const { tracks, clip } = replaceWithClip({ tracks: active.tracks, replaced: new Set(), scene, startTime });
	editor.command.execute({
		command: new ReplaceScenesCommand({ before: scenes, after: scenes.map((other) => (other.id === active.id ? { ...other, tracks } : other)), selected: [clip] }),
		ripple: false,
	});
	return clip;
}

// ---- multicam

export interface SyncReport {
	clip: ElementRef;
	/** Clips whose sound didn't match the first one's; they stay as far apart as they were. */
	unmatched: string[];
}

/** One clip out of several recordings of the same event, lined up by their sound. */
export async function makeMulticam({
	editor,
	clips,
	name,
	onProgress,
}: {
	editor: EditorCore;
	clips: ElementRef[];
	name?: string;
	onProgress?: (share: number) => void;
}): Promise<SyncReport> {
	const { tracks, id: sceneId } = editor.scenes.getActiveScene();
	const wanted = new Set(clips.map(refKey));
	const chosen = allElements(tracks).filter((element): element is VideoElement | AudioElement => wanted.has(element.id) && (element.type === "video" || element.type === "audio"));
	// Counted from the bottom track up, when they begin together.
	const cameras = chosen.filter(({ type }) => type === "video").toReversed();
	if (cameras.length < 2) throw new Error("Pick two or more video clips of the same moment.");
	const ordered = [...cameras.toSorted((a, b) => a.startTime - b.startTime), ...chosen.filter(({ type }) => type === "audio")];
	const sounds: (Float32Array | null)[] = [];
	for (const [index, element] of ordered.entries()) {
		sounds.push(await soundOf({ editor, element }));
		onProgress?.((index + 1) / (ordered.length + 1));
	}
	const unmatched: string[] = [];
	const [first, ...rest] = sounds;
	const starts = [ZERO_MEDIA_TIME];
	for (const [index, sound] of rest.entries()) {
		const element = ordered[index + 1];
		const match = first && sound ? findOffset({ a: first, b: sound, sampleRate: SYNC_RATE }) : null;
		const isMatch = match !== null && match.confidence >= LEAST_CONFIDENCE;
		if (!isMatch) unmatched.push(element.name);
		starts.push(mediaTime({ ticks: isMatch ? Math.round(match.offset * TICKS_PER_SECOND) : element.startTime - ordered[0].startTime }));
	}
	const now = editor.scenes.getActiveScene();
	if (now.id !== sceneId || now.tracks !== tracks) throw new Error("The timeline changed while the sound was compared. Try again.");
	const nested = buildMulticam({ tracks, clips: ordered, starts, name: name ?? freeName({ scenes: editor.scenes.getScenes(), base: "Multicam" }) });
	return { clip: place({ editor, nested }), unmatched };
}

/** What a clip sounds like by itself, in one channel. */
async function soundOf({ editor, element }: { editor: EditorCore; element: VideoElement | AudioElement }): Promise<Float32Array | null> {
	const alone = { ...element, startTime: ZERO_MEDIA_TIME, isSourceAudioEnabled: true, params: { ...element.params, muted: false, volume: 0 } };
	const track = { id: "sync", name: "", muted: false, hidden: false };
	const plan = buildMixPlan({
		tracks: {
			overlay: [],
			main: { ...track, type: "video", elements: alone.type === "video" ? [alone] : [] },
			audio: alone.type === "audio" ? [{ ...track, id: "sync-sound", type: "audio", elements: [alone] }] : [],
		},
		mediaAssets: editor.media.getAssets(),
	});
	if (plan.clips.length === 0) return null;
	const end = Math.min(element.duration / TICKS_PER_SECOND, SYNC_SECONDS);
	const sound = await renderPlan({ plan, start: 0, end, sampleRate: SYNC_RATE });
	const [left, right] = [sound.getChannelData(0), sound.getChannelData(1)];
	return left.map((sample, index) => (sample + right[index]) / 2);
}

/** The multicam clip that is seen now: the picked one, or the one of the same shoot under the playhead. */
export function multicamNow({ editor, clip }: { editor: EditorCore; clip: ElementRef }): { trackId: string; element: VideoElement } | null {
	const { tracks } = editor.scenes.getActiveScene();
	const time = editor.playback.getCurrentTime();
	const picked = clipAt({ editor, clip });
	const wanted = picked && sceneInClip(picked);
	if (!wanted) return null;
	for (const track of [...tracks.overlay, tracks.main]) {
		for (const element of track.elements) {
			if (element.type === "video" && sceneInClip(element) === wanted && time >= element.startTime && time < endOf(element)) return { trackId: track.id, element };
		}
	}
	return picked.type === "video" ? { trackId: clip.trackId, element: picked } : null;
}

/** Shows another camera: from the playhead on when `isCut`, else in the whole clip. */
export function chooseCamera({ editor, clip, camera, isCut }: { editor: EditorCore; clip: ElementRef; camera: string; isCut: boolean }): ElementRef | null {
	const now = multicamNow({ editor, clip });
	if (!now) return null;
	const { trackId, element } = now;
	const nested = nestedIn({ editor, element });
	if (!nested || !camerasOf(nested.tracks).some(({ id }) => id === camera)) return null;
	const same = { trackId, elementId: element.id };
	if (element.angle === camera) return same;
	const time = editor.playback.getCurrentTime();
	const before = editor.scenes.getActiveScene().tracks;
	const left = isCut && time > element.startTime ? cutToRange({ element, from: element.startTime, to: time }) : null;
	const right = left ? cutToRange({ element, from: time, to: endOf(element) }) : element;
	if (!right) return same;
	const changed = { ...right, id: left ? generateUUID() : element.id, angle: camera };
	const after = mapTracks(before, (elements) => elements.flatMap((other) => (other.id === element.id ? [...(left ? [left] : []), changed] : [other])));
	editor.command.execute({ command: new TracksSnapshotCommand({ before, after }), ripple: false });
	const chosen = { trackId, elementId: changed.id };
	editor.selection.setSelectedElements({ elements: [chosen] });
	return chosen;
}
