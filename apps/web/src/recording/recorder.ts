// Records a voice-over while the timeline plays. Lives outside React, so a
// recording goes on when the panel that started it is redrawn.

import { toast } from "sonner";
import type { EditorCore } from "@/core";
import { downloadBlob } from "@/utils/browser";
import { mediaTimeToSeconds } from "@/wasm";
import { addRecordingToTimeline, newVoiceName } from "./add-to-timeline";
import { describeMicrophoneError, openMicrophoneSettings } from "./host";
import { type Microphone, openMicrophone } from "./microphone";
import { placeRecording } from "./placement";
import { SoundBuffer } from "./sound-buffer";
import { useRecording, useRecordingSettings } from "./store";
import { buildWav } from "./wav";

const COUNTDOWN_SECONDS = 3;
const SHORTEST_SECONDS = 0.2;
const LONGEST_SECONDS = 2 * 60 * 60;
/** Quieter than any working microphone in a silent room. */
const SILENCE = 0.0004;

interface Take {
	editor: EditorCore;
	projectId: string;
	sound: SoundBuffer;
	microphone: Microphone | null;
	loudest: number;
	playheadSeconds: number;
	startedAtMs: number;
	/** End of the video, when the recording has to stop there. */
	limitSeconds?: number;
	isPlaying: boolean;
	hasMuted: boolean;
	isOver: boolean;
	stopWatching: () => void;
}

let take: Take | null = null;

/** Loudest sample of the last moment, for a meter while recording. */
export const recordingLevel = () => take?.microphone?.level() ?? 0;

/** What the microphone button does: start, call off the countdown, or finish. */
export function toggleRecording({ editor }: { editor: EditorCore }): void {
	const { phase } = useRecording.getState();
	if (phase === "idle") void start({ editor });
	else if (phase === "recording") stopRecording();
	else cancelCountdown();
}

export function stopRecording(): void {
	if (take && useRecording.getState().phase === "recording") void finish({ current: take });
}

/** Before the first word nothing is lost, so this simply goes back. */
export function cancelCountdown(): void {
	const { phase } = useRecording.getState();
	if (!take || (phase !== "starting" && phase !== "countdown")) return;
	close({ current: take });
}

export function saveUnsavedRecording(): void {
	const { unsaved } = useRecording.getState();
	if (unsaved) downloadBlob({ blob: unsaved, filename: unsaved.name });
}

async function start({ editor }: { editor: EditorCore }): Promise<void> {
	const { deviceId, hasCountdown, mutesTimeline, reducesNoise } = useRecordingSettings.getState();
	const current: Take = {
		editor,
		projectId: editor.project.getActive().metadata.id,
		sound: new SoundBuffer(),
		microphone: null,
		loudest: 0,
		playheadSeconds: 0,
		startedAtMs: 0,
		isPlaying: false,
		hasMuted: false,
		isOver: false,
		stopWatching: () => {},
	};
	take = current;
	useRecording.setState({ phase: "starting" });
	editor.playback.pause();

	try {
		// Opened before the countdown: a microphone needs a moment, and its first
		// words must not be missing.
		const microphone = await openMicrophone({
			deviceId,
			removesEcho: !mutesTimeline,
			reducesNoise,
			onSound: (samples) => hear({ current, samples }),
			onLost: () => lose({ current }),
		});
		if (current.isOver) {
			microphone.close();
			return;
		}
		current.microphone = microphone;
	} catch (error) {
		if (current.isOver) return;
		close({ current });
		const problem = await describeMicrophoneError({ error });
		toast.error(problem.title, {
			description: problem.help,
			...(problem.isBlockedBySystem ? { action: { label: "Open settings", onClick: openMicrophoneSettings }, duration: 12_000 } : {}),
		});
		return;
	}

	for (let count = hasCountdown ? COUNTDOWN_SECONDS : 0; count > 0; count--) {
		useRecording.setState({ phase: "countdown", count });
		await new Promise((resolve) => setTimeout(resolve, 1000));
		if (current.isOver) return;
	}
	begin({ current });
}

function begin({ current }: { current: Take }): void {
	const { playback, timeline } = current.editor;
	const { mutesTimeline, stopsAtEnd } = useRecordingSettings.getState();
	const playhead = playback.getCurrentTime();
	const end = timeline.getTotalDuration();
	// With nothing left to play, playing would jump back to the start.
	current.isPlaying = playhead < end;
	current.playheadSeconds = mediaTimeToSeconds({ time: playhead });
	if (current.isPlaying && stopsAtEnd) current.limitSeconds = mediaTimeToSeconds({ time: end });
	if (mutesTimeline && !playback.isMuted()) {
		playback.mute();
		current.hasMuted = true;
	}

	current.startedAtMs = performance.now();
	if (current.isPlaying) playback.play();
	const unsubscribers = [playback.subscribe(() => followPlayback({ current })), playback.onSeek(() => current.isPlaying && void finish({ current }))];
	current.stopWatching = () => {
		for (const unsubscribe of unsubscribers) unsubscribe();
	};
	useRecording.setState({ phase: "recording", startedAtMs: current.startedAtMs });
}

/** Pausing ends the recording. Reaching the end of the video does too, unless switched off. */
function followPlayback({ current }: { current: Take }): void {
	const { playback, timeline } = current.editor;
	const isPlaying = playback.getIsPlaying();
	if (isPlaying === current.isPlaying) return;
	current.isPlaying = isPlaying;
	const stoppedAtMs = performance.now();
	// At the end the player pauses first and moves the playhead there after.
	queueMicrotask(() => {
		const hasReachedEnd = !isPlaying && playback.getCurrentTime() >= timeline.getTotalDuration();
		if (hasReachedEnd && !useRecordingSettings.getState().stopsAtEnd) return;
		void finish({ current, stoppedAtMs });
	});
}

function hear({ current, samples }: { current: Take; samples: Float32Array }): void {
	if (current.isOver && useRecording.getState().phase !== "saving") return;
	current.sound.add({ samples });
	if (current.startedAtMs === 0) return;
	current.loudest = Math.max(current.loudest, current.microphone?.level() ?? 0);
	if (performance.now() - current.startedAtMs > LONGEST_SECONDS * 1000 && !current.isOver) {
		toast("Recording stopped after two hours.");
		void finish({ current });
	}
}

function lose({ current }: { current: Take }): void {
	if (current.isOver) return;
	if (current.startedAtMs === 0) {
		close({ current });
		toast.error("The microphone was disconnected");
		return;
	}
	toast.warning("The microphone was disconnected", { description: "Everything up to that moment is kept." });
	void finish({ current });
}

/** Lets go of the microphone and puts the sound of the timeline back. */
function close({ current }: { current: Take }): void {
	const { playback } = current.editor;
	current.isOver = true;
	current.stopWatching();
	current.microphone?.close();
	if (current.hasMuted && playback.isMuted()) playback.unmute();
	if (take !== current) return;
	take = null;
	useRecording.setState({ phase: "idle", count: 0, startedAtMs: 0 });
}

async function finish({ current, stoppedAtMs = performance.now() }: { current: Take; stoppedAtMs?: number }): Promise<void> {
	const { editor, microphone, sound, projectId } = current;
	if (current.isOver || !microphone) return;
	current.isOver = true;
	current.stopWatching();
	useRecording.setState({ phase: "saving" });
	if (editor.playback.getIsPlaying()) editor.playback.pause();

	let file: File | null = null;
	try {
		await microphone.finish();
		const { sampleRate, latencySeconds } = microphone;
		const firstSampleAtMs = microphone.firstSampleAtMs();
		const placement =
			firstSampleAtMs === null
				? null
				: placeRecording({
						playheadSeconds: current.playheadSeconds,
						startedAtMs: current.startedAtMs,
						stoppedAtMs,
						firstSampleAtMs,
						inputLatencySeconds: latencySeconds,
						sampleRate,
						frames: sound.frames,
						limitSeconds: current.limitSeconds,
					});
		if (!placement) {
			toast.error("The microphone gave no sound", { description: "Check that it is switched on, or pick another one." });
			return;
		}
		if (placement.durationSeconds < SHORTEST_SECONDS) {
			toast("That was too short to keep.");
			return;
		}
		const name = newVoiceName({ editor });
		const wav = buildWav({ sound: sound.toBlob(), sampleRate, skipFrames: placement.skipFrames, frames: placement.frames });
		file = new File([wav], `${name}.wav`, { type: "audio/wav" });
		await addRecordingToTimeline({ editor, projectId, file, name, placement });
		if (current.loudest < SILENCE) {
			toast.warning("This recording is silent", { description: "Check that the microphone isn't muted, or pick another one." });
		}
	} catch (error) {
		console.error("Recording could not be added:", error);
		// Whatever went wrong, the words are not lost.
		file ??= new File([buildWav({ sound: sound.toBlob(), sampleRate: microphone.sampleRate, skipFrames: 0, frames: sound.frames })], "Voice.wav", { type: "audio/wav" });
		useRecording.setState({ unsaved: file });
		toast.error("The recording couldn't be added", {
			description: "It is still here. Save it as a file to keep it.",
			duration: Number.POSITIVE_INFINITY,
			action: { label: "Save file", onClick: saveUnsavedRecording },
		});
	} finally {
		close({ current });
	}
}
