import type { EditorCore } from "@/core";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";

/** Heard before and after, to tell how a word sits between the others. */
const AROUND = 0.7 * TICKS_PER_SECOND;

let stopWatching = () => {};

/** Plays a few words with a little around them, then pauses. Times are timeline ticks. */
export function playStretch({ editor, start, end }: { editor: EditorCore; start: number; end: number }): void {
	stopWatching();
	const { playback } = editor;
	const until = end + AROUND;
	playback.seek({ time: mediaTime({ ticks: Math.max(0, Math.round(start - AROUND)) }) });
	if (!playback.getIsPlaying()) playback.play();
	const stops = [
		playback.onUpdate((time) => {
			if (time < until) return;
			stopWatching();
			playback.pause();
		}),
		// Moving the playhead or pausing by hand ends it too.
		playback.onSeek(() => stopWatching()),
		playback.subscribe(() => {
			if (!playback.getIsPlaying()) stopWatching();
		}),
	];
	stopWatching = () => {
		stopWatching = () => {};
		for (const stop of stops) stop();
	};
}
