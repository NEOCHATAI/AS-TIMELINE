// Where a recording belongs on the timeline. Plain numbers in seconds, so it can
// be tested without a microphone or the editor.

export interface RecordingTimes {
	/** Playhead when the timeline started to run. */
	playheadSeconds: number;
	/** Wall clock when the timeline started to run. */
	startedAtMs: number;
	/** Wall clock when recording was stopped. */
	stoppedAtMs: number;
	/** Wall clock when the computer got the first sample. */
	firstSampleAtMs: number;
	/** How long the microphone and driver hold sound before the computer gets it. */
	inputLatencySeconds: number;
	sampleRate: number;
	frames: number;
	/** The clip may not reach past this, so a voice-over can't make the video longer. */
	limitSeconds?: number;
}

export interface RecordingPlacement {
	startSeconds: number;
	durationSeconds: number;
	skipFrames: number;
	frames: number;
}

/**
 * The microphone opens before the timeline runs and sound reaches the computer
 * late. This finds the samples that were spoken while the playhead moved, and
 * where the first of them belongs. Null when nothing was.
 */
export function placeRecording({
	playheadSeconds,
	startedAtMs,
	stoppedAtMs,
	firstSampleAtMs,
	inputLatencySeconds,
	sampleRate,
	frames,
	limitSeconds = Number.POSITIVE_INFINITY,
}: RecordingTimes): RecordingPlacement | null {
	const spokenAt = firstSampleAtMs / 1000 - inputLatencySeconds;
	const skipFrames = Math.max(0, Math.round((startedAtMs / 1000 - spokenAt) * sampleRate));
	// Only when the microphone was slower than the playhead.
	const lateSeconds = Math.max(0, spokenAt - startedAtMs / 1000);
	const startSeconds = playheadSeconds + lateSeconds;

	const spokenSeconds = (stoppedAtMs - startedAtMs) / 1000 - lateSeconds;
	const wanted = Math.floor(Math.min(spokenSeconds, limitSeconds - startSeconds) * sampleRate);
	const kept = Math.min(frames - skipFrames, wanted);
	if (kept <= 0) return null;
	return { startSeconds, durationSeconds: kept / sampleRate, skipFrames, frames: kept };
}

const VOICE_NAME = /^Voice (\d+)(?:\.\w+)?$/;

/** "Voice 3" when the project has "Voice 1" and "Voice 2". */
export function nextVoiceName({ names }: { names: readonly string[] }): string {
	const numbers = names.map((name) => Number(VOICE_NAME.exec(name)?.[1] ?? 0));
	return `Voice ${Math.max(0, ...numbers) + 1}`;
}

export interface VoiceTrack {
	id: string;
	isMuted: boolean;
	clips: ReadonlyArray<{ name: string; start: number; end: number }>;
}

/**
 * The audio track for a new recording: one that already holds voice, else an
 * empty one. Never between someone's music, and never a muted track, where it
 * would seem lost. Null means a new track is needed.
 */
export function pickVoiceTrack({ tracks, start, end }: { tracks: readonly VoiceTrack[]; start: number; end: number }): string | null {
	const free = tracks.filter(({ isMuted, clips }) => !isMuted && clips.every((clip) => clip.end <= start || clip.start >= end));
	const withVoice = free.find(({ clips }) => clips.some(({ name }) => VOICE_NAME.test(name)));
	return (withVoice ?? free.find(({ clips }) => clips.length === 0))?.id ?? null;
}

/** 75 becomes "1:15". */
export function formatElapsed({ seconds }: { seconds: number }): string {
	const whole = Math.max(0, Math.floor(seconds));
	return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
