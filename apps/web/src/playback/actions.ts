import type { EditorCore } from "@/core";
import { clampMediaTime, roundFrameTime, roundMediaTime, ZERO_MEDIA_TIME } from "@/wasm";
import { frameLength } from "./clock";
import { nextSpeed } from "./shuttle";
import { shuttleKeys } from "./shuttle-keys";

/** L: plays, and faster with every press. While K is held it goes one frame forward. */
export function shuttleForward({ editor }: { editor: EditorCore }): void {
	shuttle({ editor, direction: 1 });
}

/** J: plays backwards, and faster with every press. While K is held it goes one frame back. */
export function shuttleBackward({ editor }: { editor: EditorCore }): void {
	shuttle({ editor, direction: -1 });
}

/** K: pauses. */
export function shuttleStop({ editor }: { editor: EditorCore }): void {
	if (!shuttleKeys.isRepeat) shuttleKeys.noteStop();
	if (editor.playback.getIsPlaying()) editor.playback.pause();
}

function shuttle({ editor, direction }: { editor: EditorCore; direction: 1 | -1 }): void {
	if (shuttleKeys.isStopHeld) {
		stepFrames({ editor, frames: direction });
		return;
	}
	if (shuttleKeys.isRepeat) return;
	const { playback } = editor;
	const current = playback.getIsPlaying() ? playback.getSpeed() : 0;
	playback.play({ speed: nextSpeed({ current, direction }) });
}

/** Pauses and moves the playhead by whole frames; negative goes back. */
export function stepFrames({ editor, frames }: { editor: EditorCore; frames: number }): void {
	const { playback, timeline, project } = editor;
	if (playback.getIsPlaying()) playback.pause();
	const { fps } = project.getActive().settings;
	const from = roundFrameTime({ time: playback.getCurrentTime(), fps });
	const time = roundMediaTime({ time: from + frames * frameLength(fps) });
	playback.seek({ time: clampMediaTime({ time, min: ZERO_MEDIA_TIME, max: timeline.getTotalDuration() }) });
}

/** Repeats the marked part, or the whole timeline when nothing is marked. */
export function setLooping({ editor, isLooping }: { editor: EditorCore; isLooping: boolean }): void {
	editor.playback.setLooping({ isLooping });
}

export function toggleLooping({ editor }: { editor: EditorCore }): void {
	setLooping({ editor, isLooping: !editor.playback.getIsLooping() });
}
