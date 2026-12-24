export interface Voice {
	id: string;
	name: string;
	/** Such as "en-US". */
	language: string;
	gender?: "male" | "female";
}

export interface SpeechJob {
	texts: string[];
	voiceId?: string;
	/** A speed for each text: 1 is the voice's own, from 0.5 to 2. */
	rates?: number[];
}

export type VoicesAnswer = { voices: Voice[] } | { problem: string };
/** Wave files, one for each text. */
export type SpeechAnswer = { sounds: Uint8Array[] } | { problem: string } | { isStopped: true };

/** The part of the desktop shell this needs (see shell/src/speech.mjs). It has the voices. */
export interface SpeechHost {
	voices(): Promise<VoicesAnswer>;
	speak(job: SpeechJob): Promise<SpeechAnswer>;
	stop(): Promise<void>;
	/** How much is done, from 0 to 1. */
	onProgress(handler: (share: number) => void): () => void;
}

/** Null in a plain browser, which has no way to keep what a voice says. */
export function speechHost(): SpeechHost | null {
	if (typeof window === "undefined") return null;
	return (window as Window & { asHost?: { speech?: SpeechHost } }).asHost?.speech ?? null;
}
