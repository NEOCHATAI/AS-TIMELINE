// The timeline tools, each doing its whole job as one undo step. Buttons,
// shortcuts, drags and the AI all go through these.

import { clampAnimationsToDuration } from "@/animation";
import { SetTrackLockCommand, TracksSnapshotCommand, UpdateElementsCommand } from "@/commands/timeline";
import type { EditorCore } from "@/core";
import { hasInside } from "@/nested/media";
import type { GroupResizeResult, GroupResizeUpdate, ResizeSide } from "@/timeline/group-resize";
import type { ElementRef, SceneTracks, TimelineElement } from "@/timeline/types";
import { applyElementUpdate } from "@/timeline/update-pipeline";
import { generateUUID } from "@/utils/id";
import { type MediaTime, mediaTime, TICKS_PER_SECOND } from "@/wasm";
import type { FrameRate } from "opencut-wasm";
import { clipsAfter, planCloseGaps, planMove } from "./arrange";
import { allTracks, endOf, type FoundClip, findClips, hasFootage, mapTracks, pushApart, refOf } from "./clips";
import { planFreeze } from "./freeze";
import { COLOR_LABELS, labelColor } from "./labels";
import { findSoundOf, inSync, isOneGroup, withLinked } from "./links";
import { openTracks } from "./locks";
import { fitsClip, isMediaClip, withMedia } from "./replace";
import { asClip, isGroupChanged, SETTINGS_GROUPS, type SettingsGroup, settingsPatch, sharedGroups, TIMING_GROUP } from "./paste-settings";
import { findCuts, planRoll, planSlide, planSlip } from "./trim";

interface OnClip extends ElementRef {
	editor: EditorCore;
}

/**
 * Shows a later part of the footage (earlier when `delta` is negative) while the
 * clip stays where it is. `delta` is time on the timeline, so a clip at double
 * speed moves through twice as much footage. Sound that is linked to a video
 * slips along. Returns how far it went, which is less when the footage ends.
 */
export function slipClip({ editor, trackId, elementId, delta }: OnClip & { delta: MediaTime }): MediaTime {
	const { tracks, fps, element } = readClip({ editor, trackId, elementId });
	if (!hasFootage(element)) throw new Error("Only video and sound clips can be slipped. This one has no footage to move.");
	const plan = planSlip({ tracks, fps, clips: inSync({ tracks, clips: withLinked({ tracks, refs: [{ trackId, elementId }] }) }), deltaTime: delta });
	return commitTrim({
		editor,
		plan,
		delta,
		nothing: `There is no more footage ${delta > 0 ? "after" : "before"} what this clip shows.`,
	});
}

/**
 * Moves a clip, and what is linked with it, while the clips it touches get
 * longer and shorter to make room. Returns how far it went.
 */
export function slideClip({ editor, trackId, elementId, delta }: OnClip & { delta: MediaTime }): MediaTime {
	const { tracks, fps } = readClip({ editor, trackId, elementId });
	const plan = planSlide({ tracks, fps, clips: withLinked({ tracks, refs: [{ trackId, elementId }] }), deltaTime: delta });
	return commitTrim({
		editor,
		plan,
		delta,
		nothing: "This clip can't slide that way. The clips next to it have no footage or length left to give.",
	});
}

/**
 * Moves the cut at the start or end of a clip: this clip gets longer and the one
 * it touches shorter, or the other way round. Linked clips that end there do
 * the same. Returns how far the cut went.
 */
export function rollCut({
	editor,
	trackId,
	elementId,
	edge,
	delta,
}: OnClip & { edge: "start" | "end"; delta: MediaTime }): MediaTime {
	const { tracks, fps } = readClip({ editor, trackId, elementId });
	const side: ResizeSide = edge === "start" ? "left" : "right";
	const cuts = findCuts({ tracks, clips: withLinked({ tracks, refs: [{ trackId, elementId }] }), side });
	if (cuts.length === 0) throw new Error(`No clip touches the ${edge} of this one, so there is no cut to move.`);
	const plan = planRoll({ tracks, fps, cuts, deltaTime: delta });
	return commitTrim({
		editor,
		plan,
		delta,
		nothing: "The cut can't move that way. One of the clips has no footage or length left.",
	});
}

export interface SettingsChoice {
	id: SettingsGroup;
	label: string;
	/** Whether the copied clip has something in it. Pasting the others sets things back. */
	isChanged: boolean;
}

/** What of the copied clips can be pasted onto these clips. Empty when nothing was copied. */
export function getCopiedSettings({ editor, targets = selectedIn(editor) }: { editor: EditorCore; targets?: readonly ElementRef[] }): SettingsChoice[] {
	const sources = copiedClips(editor);
	const pairs = findClips({ tracks: tracksOf(editor), refs: targets }).flatMap(({ element }) => {
		const from = sourceFor({ sources, target: element });
		return from ? [{ from, groups: sharedGroups({ from, to: element }) }] : [];
	});
	return SETTINGS_GROUPS.flatMap(({ id, label }) => {
		const having = pairs.filter(({ groups }) => groups.includes(id));
		return having.length > 0 ? [{ id, label, isChanged: having.some(({ from }) => isGroupChanged({ clip: from, group: id })) }] : [];
	});
}

/**
 * Gives clips the look and settings of the clip that was copied. Without
 * `groups` that is everything that was changed on it, except its speed. Returns
 * how many clips got something.
 */
export function pasteSettings({
	editor,
	targets = selectedIn(editor),
	groups,
}: {
	editor: EditorCore;
	targets?: readonly ElementRef[];
	groups?: readonly SettingsGroup[];
}): number {
	const sources = copiedClips(editor);
	if (sources.length === 0) throw new Error("Copy a clip first. Then select the clips that should get its settings.");
	return giveSettings({ editor, sources, targets, groups });
}

/** The same without the clipboard: from one clip on the timeline to others. */
export function copySettings({
	editor,
	from,
	targets,
	groups,
}: {
	editor: EditorCore;
	from: ElementRef;
	targets: readonly ElementRef[];
	groups?: readonly SettingsGroup[];
}): number {
	return giveSettings({ editor, sources: [readClip({ editor, ...from }).element], targets, groups });
}

function giveSettings({
	editor,
	sources,
	targets,
	groups,
}: {
	editor: EditorCore;
	sources: readonly TimelineElement[];
	targets: readonly ElementRef[];
	groups?: readonly SettingsGroup[];
}): number {
	const before = tracksOf(editor);
	const found = findClips({ tracks: before, refs: targets });
	if (found.length === 0) throw new Error("Select the clips that should get the settings first.");

	const changed = new Map<string, TimelineElement>();
	for (const { track, element } of found) {
		const from = sourceFor({ sources, target: element });
		if (!from) continue;
		const wanted = sharedGroups({ from, to: element }).filter((group) =>
			groups ? groups.includes(group) : group !== TIMING_GROUP && isGroupChanged({ clip: from, group }),
		);
		if (wanted.length === 0) continue;
		const patch = settingsPatch({ from, to: element, groups: new Set(wanted) });
		const next = applyElementUpdate({ element, patch, context: { tracks: before, trackId: track.id } });
		// Keyframes keep their times, and this clip may be shorter than the copied one.
		const animations = clampAnimationsToDuration({ animations: next.animations, duration: next.duration });
		changed.set(element.id, { ...next, animations });
	}
	if (changed.size === 0) {
		throw new Error(
			groups ? "These clips can't have the chosen settings." : "The copied clip has no changed settings that fit the selected clips.",
		);
	}
	const after = mapTracks({
		tracks: before,
		change: ({ elements }) =>
			elements.some(({ id }) => changed.has(id)) ? elements.map((element) => changed.get(element.id) ?? element) : elements,
	});
	// A slower clip is longer: what comes after it makes room.
	const longer = found.filter(({ element }) => (changed.get(element.id)?.duration ?? 0) > element.duration);
	changeTracks({ editor, after: pushApart({ tracks: after, trackIds: new Set(longer.map(({ track }) => track.id)) }) });
	return changed.size;
}

const STILL_LENGTH = mediaTime({ ticks: 2 * TICKS_PER_SECOND });

/**
 * Holds the picture of a video clip at a moment, the playhead by default. The
 * clip is cut there, with what is linked to it, and what comes after it on those
 * tracks moves along. Without a clip it takes the selected one under the
 * playhead, else the one on the main track. Returns the still.
 */
export function freezeFrame({
	editor,
	clip,
	time = editor.playback.getCurrentTime(),
	length = STILL_LENGTH,
}: {
	editor: EditorCore;
	clip?: ElementRef;
	time?: MediaTime;
	length?: MediaTime;
}): ElementRef {
	const { fps } = editor.project.getActive().settings;
	const frame = mediaTime({ ticks: Math.round((TICKS_PER_SECOND * fps.denominator) / fps.numerator) });
	if (!(length >= frame)) throw new Error("A freeze frame has to last at least one frame.");
	const tracks = tracksOf(editor);
	const shown = allTracks(openTracks(tracks)).flatMap((track) => {
		const element = track.elements.find((other) => time >= other.startTime && time < endOf(other));
		return element ? [refOf({ track, element })] : [];
	});
	const isIn = (refs: readonly ElementRef[], { elementId }: ElementRef) => refs.some((ref) => ref.elementId === elementId);
	const candidates = clip
		? [clip]
		: [
				...selectedIn(editor).filter((ref) => isIn(shown, ref)),
				...shown.filter(({ trackId }) => trackId === tracks.main.id),
				...shown,
			];
	const found = findClips({ tracks, refs: candidates }).find(({ element }) => element.type === "video");
	if (!found || found.element.type !== "video") {
		throw new Error(clip ? "Only video clips can be frozen." : "Put the playhead on a video clip first.");
	}
	const { track, element } = found;
	if (time < element.startTime || time > endOf(element)) throw new Error("That moment is outside the clip. Put the playhead on the clip first.");
	const linked = withLinked({ tracks, refs: [refOf(found)] }).slice(1);
	const { tracks: after, still } = planFreeze({ tracks, clip: { trackId: track.id, element }, linked, time, length, fps });
	changeTracks({ editor, after, selected: [still], ripple: false });
	return still;
}

/**
 * Puts another file of the project in a clip. Its place, length, speed, look and
 * keyframes stay; `from` says where in the file to start. `isShorter` tells that
 * the file didn't last long enough to fill the clip.
 */
export function replaceClip({
	editor,
	trackId,
	elementId,
	mediaId,
	from,
}: OnClip & { mediaId: string; from?: MediaTime }): { isShorter: boolean } {
	const { tracks, fps, element } = readClip({ editor, trackId, elementId });
	if (!isMediaClip(element)) throw new Error("Only video, photo and sound clips can get other media.");
	const asset = editor.media.getAssets().find(({ id }) => id === mediaId);
	if (!asset) throw new Error("That file isn't in this project.");
	if (!fitsClip({ element, asset })) {
		throw new Error(element.type === "audio" ? "This clip is sound. Pick a file that has sound." : "This clip has a picture. Pick a video or a photo.");
	}
	if (asset.type !== "image" && !((asset.duration ?? 0) > 0)) throw new Error("That file has no length, so it can't be played.");
	const scenes = editor.scenes.getScenes();
	if (asset.nested && hasInside({ scenes, sceneId: asset.nested.sceneId, searched: editor.scenes.getActiveScene().id })) {
		throw new Error("A timeline can't be inside itself.");
	}
	const next = withMedia({ element, asset, from, fps });
	const after = mapTracks({
		tracks,
		change: ({ track, elements }) => (track.id === trackId ? elements.map((other) => (other.id === elementId ? next : other)) : elements),
	});
	changeTracks({ editor, after });
	return { isShorter: next.duration < element.duration };
}

/** Locks a track, or unlocks it. Without `isLocked` it does whichever it isn't. Returns whether the track is locked now. */
export function lockTrack({ editor, trackId, isLocked }: { editor: EditorCore; trackId: string; isLocked?: boolean }): boolean {
	const track = allTracks(tracksOf(editor)).find(({ id }) => id === trackId);
	if (!track) throw new Error("That track isn't on the timeline any more.");
	const wasLocked = track.locked === true;
	const next = isLocked ?? !wasLocked;
	if (next !== wasLocked) editor.command.execute({ command: new SetTrackLockCommand({ trackId, isLocked: next }), ripple: false });
	return next;
}

/**
 * Links clips, so they are selected, moved, trimmed and deleted together. A
 * video on its own is linked with the sound that was taken out of it. Returns
 * the clips that are linked now.
 */
export function linkClips({ editor, clips = selectedIn(editor) }: { editor: EditorCore; clips?: readonly ElementRef[] }): ElementRef[] {
	const tracks = tracksOf(editor);
	const found = findClips({ tracks, refs: clips });
	const sound = found.length === 1 ? findSoundOf({ tracks, element: found[0].element }) : null;
	// Who is linked already comes along, or the old group would fall apart.
	const refs = withLinked({ tracks, refs: [...found.map(refOf), ...(sound ? [sound] : [])] });
	if (refs.length < 2) throw new Error("Select two or more clips to link them.");
	if (isOneGroup({ tracks, refs })) throw new Error("These clips are linked already.");
	setLink({ editor, refs, linkId: generateUUID() });
	editor.selection.setSelectedElements({ elements: refs });
	return refs;
}

/** Takes clips out of the group they are linked in. Returns how many were. */
export function unlinkClips({ editor, clips = selectedIn(editor) }: { editor: EditorCore; clips?: readonly ElementRef[] }): number {
	const refs = findClips({ tracks: tracksOf(editor), refs: clips }).flatMap((clip) => (clip.element.linkId === undefined ? [] : [refOf(clip)]));
	if (refs.length === 0) throw new Error("These clips aren't linked.");
	setLink({ editor, refs, linkId: undefined });
	return refs.length;
}

function setLink({ editor, refs, linkId }: { editor: EditorCore; refs: readonly ElementRef[]; linkId: string | undefined }): void {
	changeClips({ editor, ids: new Set(refs.map(({ elementId }) => elementId)), change: (element) => ({ ...element, linkId }) });
}

/**
 * Selects every clip that starts at the playhead or after it, with what is
 * linked to them: on all tracks, or only on one.
 */
export function selectAfterPlayhead({
	editor,
	trackId,
	time = editor.playback.getCurrentTime(),
}: {
	editor: EditorCore;
	trackId?: string;
	time?: MediaTime;
}): ElementRef[] {
	const tracks = tracksOf(editor);
	const elements = withLinked({ tracks, refs: clipsAfter({ tracks, time, trackId }) });
	if (elements.length === 0) throw new Error(`No clip starts after the playhead${trackId === undefined ? "" : " on this track"}.`);
	editor.selection.setSelectedElements({ elements });
	return elements;
}

/**
 * Moves clips by a few frames, later or earlier (negative). They stop at the
 * clips next to them. Returns how far they went.
 */
export function nudgeClips({
	editor,
	frames,
	clips = selectedIn(editor),
}: {
	editor: EditorCore;
	frames: number;
	clips?: readonly ElementRef[];
}): MediaTime {
	if (findClips({ tracks: tracksOf(editor), refs: clips }).length === 0) throw new Error("Select the clips you want to move first.");
	const { fps } = editor.project.getActive().settings;
	const deltaTime = mediaTime({ ticks: Math.round((frames * TICKS_PER_SECOND * fps.denominator) / fps.numerator) });
	const plan = planMove({ tracks: tracksOf(editor), clips, deltaTime });
	if (plan.deltaTime !== 0) changeTracks({ editor, after: plan.tracks, ripple: false });
	else if (deltaTime !== 0) {
		throw new Error(
			plan.isAtMainStart
				? "The first clip of the main track always starts at the beginning, so it can't be moved on its own."
				: "There is no room to move that way.",
		);
	}
	return plan.deltaTime;
}

/** Moves the clips of a track up against each other. Returns how many gaps were closed. */
export function closeGaps({ editor, trackId }: { editor: EditorCore; trackId: string }): number {
	const tracks = tracksOf(editor);
	if (!allTracks(tracks).some(({ id }) => id === trackId)) throw new Error("That track isn't on the timeline any more.");
	const { tracks: after, closed, kept } = planCloseGaps({ tracks, trackId });
	if (closed + kept === 0) throw new Error("There are no gaps between the clips on this track.");
	if (allTracks(after).every((track, index) => track === allTracks(tracks)[index])) {
		throw new Error("The gaps can't be closed, because linked clips on other tracks are in the way.");
	}
	changeTracks({ editor, after, ripple: false });
	return closed;
}

/** Gives clips a colour on the timeline, or takes it away with null. Returns how many clips changed. */
export function labelClips({
	editor,
	label,
	clips = selectedIn(editor),
}: {
	editor: EditorCore;
	/** The id of one of `COLOR_LABELS`. */
	label: string | null;
	clips?: readonly ElementRef[];
}): number {
	if (label !== null && !labelColor(label)) throw new Error(`There is no label "${label}". Pick ${COLOR_LABELS.map(({ id }) => id).join(", ")}.`);
	const found = findClips({ tracks: tracksOf(editor), refs: clips });
	if (found.length === 0) throw new Error("Select the clips you want to label first.");
	const colorLabel = label ?? undefined;
	const ids = new Set(found.flatMap(({ element }) => (element.colorLabel === colorLabel ? [] : [element.id])));
	if (ids.size > 0) changeClips({ editor, ids, change: (element) => ({ ...element, colorLabel }) });
	return ids.size;
}

const selectedIn = (editor: EditorCore): readonly ElementRef[] => editor.selection.getSelectedElements();
const tracksOf = (editor: EditorCore): SceneTracks => editor.scenes.getActiveScene().tracks;

function copiedClips(editor: EditorCore): TimelineElement[] {
	const entry = editor.clipboard.getEntry();
	return entry?.type === "elements" ? entry.items.map(({ element }) => asClip(element)) : [];
}

/** A copied video with its sound goes onto videos and sounds alike. */
const sourceFor = ({ sources, target }: { sources: readonly TimelineElement[]; target: TimelineElement }): TimelineElement | undefined =>
	sources.find(({ type }) => type === target.type) ?? sources[0];

/** Saves a change to several clips as one undo step. */
function changeTracks({
	editor,
	after,
	selected,
	ripple,
}: {
	editor: EditorCore;
	after: SceneTracks;
	selected?: readonly ElementRef[];
	/** Whether to close the gaps it leaves. Without it, what the ripple button says. */
	ripple?: boolean;
}): void {
	editor.command.execute({ command: new TracksSnapshotCommand({ before: tracksOf(editor), after, selected }), ripple });
}

/** For changes that leave the place and length of the clips alone. */
function changeClips({
	editor,
	ids,
	change,
}: {
	editor: EditorCore;
	ids: ReadonlySet<string>;
	change: (element: TimelineElement) => TimelineElement;
}): void {
	const after = mapTracks({
		tracks: tracksOf(editor),
		change: ({ elements }) =>
			elements.some(({ id }) => ids.has(id)) ? elements.map((element) => (ids.has(element.id) ? change(element) : element)) : elements,
	});
	changeTracks({ editor, after, ripple: false });
}

/** These trims fill what they open up themselves, so gaps are never closed after them. */
export function applyTrim({ editor, updates }: { editor: EditorCore; updates: GroupResizeUpdate[] }): void {
	editor.command.execute({ command: new UpdateElementsCommand({ updates }), ripple: false });
}

function commitTrim({
	editor,
	plan,
	delta,
	nothing,
}: {
	editor: EditorCore;
	plan: GroupResizeResult;
	delta: MediaTime;
	nothing: string;
}): MediaTime {
	if (plan.deltaTime !== 0) applyTrim({ editor, updates: plan.updates });
	else if (delta !== 0) throw new Error(nothing);
	return plan.deltaTime;
}

function readClip({ editor, trackId, elementId }: OnClip): FoundClip & { tracks: SceneTracks; fps: FrameRate } {
	const { tracks } = editor.scenes.getActiveScene();
	const [clip] = findClips({ tracks, refs: [{ trackId, elementId }] });
	if (!clip) throw new Error("That clip isn't on the timeline any more.");
	return { tracks, fps: editor.project.getActive().settings.fps, ...clip };
}