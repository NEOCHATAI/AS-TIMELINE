// Locked tracks. Every command goes through `respectLocks`, every selection
// through `selectable`, and `openTracks` is what can be clicked or placed on.

import type { Command } from "@/commands/base-command";
import type { EditorCore } from "@/core";
import type { ElementRef, SceneTracks, TimelineElement, TimelineTrack, TScene } from "@/timeline/types";
import { allTracks } from "./clips";

const LOCKED = "That track is locked. Click the padlock beside the track to unlock it first.";

/**
 * Undoes what a command did to locked tracks and keeps the rest. When nothing
 * would be left, or a clip went into or out of a locked track, the whole
 * command is taken back and this says why.
 */
export function respectLocks({
	editor,
	command,
	before,
}: {
	editor: EditorCore;
	/** Commands that swap the whole project set `ignoresLocks`. */
	command: Pick<Command, "undo"> & { ignoresLocks?: boolean };
	before: TScene | null;
}): void {
	const scene = editor.scenes.getActiveSceneOrNull();
	if (!before || !scene || scene.id !== before.id || command.ignoresLocks) return;
	const tracks = keepLocked({ before: before.tracks, after: scene.tracks });
	if (tracks === scene.tracks) return;
	if (!tracks) {
		command.undo();
		throw new Error(LOCKED);
	}
	editor.timeline.updateTracks(tracks);
}

/** `after` with the clips of locked tracks as they were, or null when that leaves nothing or loses a clip. */
export function keepLocked({ before, after }: { before: SceneTracks; after: SceneTracks }): SceneTracks | null {
	if (before === after) return after;
	const locked = allTracks(before).filter((track) => track.locked);
	if (locked.length === 0) return after;

	const now = new Map(allTracks(after).map((track) => [track.id, track]));
	const touched = new Set(
		locked.flatMap(({ id, elements }) => {
			const track = now.get(id);
			// A track that is no longer locked was unlocked by this very change.
			const isTouched = track ? track.locked && !isSameList(track.elements, elements) : elements.length > 0;
			return isTouched ? [id] : [];
		}),
	);
	if (touched.size === 0) return after;

	const home = new Map(allTracks(before).flatMap(({ id, elements }) => elements.map((element) => [element.id, id] as const)));
	for (const { id, elements } of now.values()) {
		for (const element of elements) {
			const from = home.get(element.id);
			if (from !== undefined && from !== id && (touched.has(from) || touched.has(id))) return null;
		}
	}
	const kept: SceneTracks = {
		overlay: putBack({ before: before.overlay, after: after.overlay, touched }),
		main: putBack({ before: [before.main], after: [after.main], touched })[0],
		audio: putBack({ before: before.audio, after: after.audio, touched }),
	};
	const [was, is] = [allTracks(before), allTracks(kept)];
	return was.length === is.length && was.every((track, index) => isSameTrack(track, is[index])) ? null : kept;
}

/** The clips of these that aren't on a locked track. */
export function selectable({ editor, elements }: { editor: EditorCore; elements: ElementRef[] }): ElementRef[] {
	const tracks = editor.scenes.getActiveSceneOrNull()?.tracks;
	if (!tracks || elements.length === 0) return elements;
	const locked = new Set(allTracks(tracks).flatMap(({ id, locked }) => (locked ? [id] : [])));
	return locked.size === 0 ? elements : elements.filter(({ trackId }) => !locked.has(trackId));
}

/** The tracks with nothing on them that is locked. */
export function openTracks(tracks: SceneTracks): SceneTracks {
	if (!allTracks(tracks).some(({ locked }) => locked)) return tracks;
	return {
		overlay: tracks.overlay.filter(({ locked }) => !locked),
		main: tracks.main.locked ? { ...tracks.main, elements: [] } : tracks.main,
		audio: tracks.audio.filter(({ locked }) => !locked),
	};
}

function putBack<TTrack extends TimelineTrack>({
	before,
	after,
	touched,
}: {
	before: readonly TTrack[];
	after: readonly TTrack[];
	touched: ReadonlySet<string>;
}): TTrack[] {
	const was = new Map(before.map((track) => [track.id, track]));
	const kept = after.map((track) => (touched.has(track.id) ? { ...track, elements: was.get(track.id)?.elements ?? track.elements } : track));
	for (const [index, track] of before.entries()) {
		if (touched.has(track.id) && !kept.some(({ id }) => id === track.id)) kept.splice(index, 0, track);
	}
	return kept;
}

const isSameList = (a: readonly TimelineElement[], b: readonly TimelineElement[]): boolean =>
	a.length === b.length && a.every((element, index) => element === b[index]);

function isSameTrack(a: TimelineTrack, b: TimelineTrack): boolean {
	if (a === b) return true;
	const { elements: clips, ...settings } = a;
	const { elements: others, ...otherSettings } = b;
	const fields = new Map<string, unknown>(Object.entries(otherSettings));
	return isSameList(clips, others) && Object.entries(settings).every(([key, value]) => fields.get(key) === value) && fields.size === Object.keys(settings).length;
}