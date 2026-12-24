import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DEFAULT_MICROPHONE } from "./microphone";

export type RecordingPhase = "idle" | "starting" | "countdown" | "recording" | "saving";

interface RecordingState {
	phase: RecordingPhase;
	/** Seconds left on the countdown. */
	count: number;
	/** `performance.now()` when recording began. */
	startedAtMs: number;
	/** The last recording that didn't reach the timeline, so it can still be saved. */
	unsaved: File | null;
}

/** What the recorder is doing right now. Only recorder.ts writes to it. */
export const useRecording = create<RecordingState>()(() => ({ phase: "idle", count: 0, startedAtMs: 0, unsaved: null }));

export interface RecordingSettings {
	deviceId: string;
	hasCountdown: boolean;
	mutesTimeline: boolean;
	stopsAtEnd: boolean;
	reducesNoise: boolean;
}

export const useRecordingSettings = create<RecordingSettings & { change: (settings: Partial<RecordingSettings>) => void }>()(
	persist(
		(set) => ({
			deviceId: DEFAULT_MICROPHONE,
			hasCountdown: true,
			mutesTimeline: false,
			stopsAtEnd: true,
			reducesNoise: true,
			change: (settings) => set(settings),
		}),
		{ name: "as-timeline-recording" },
	),
);
