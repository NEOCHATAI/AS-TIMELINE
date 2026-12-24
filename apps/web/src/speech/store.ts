import { toast } from "sonner";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { EditorCore } from "@/core";
import { guessLanguage } from "@/transcription/guess-language";
import { listVoices, ReadingStoppedError, readTextAloud, readTitlesAloud, speakText } from "./actions";
import type { Voice } from "./host";
import { pickVoice } from "./voices";
import { type Sound, writeWave } from "./wave";

interface SpeechSettings {
	/** Null until one is picked. */
	voiceId: string | null;
	rate: number;
}

export const useSpeechSettings = create<SpeechSettings>()(persist((): SpeechSettings => ({ voiceId: null, rate: 1 }), { name: "speech" }));

export type Work = "listen" | "add" | "titles";

interface Speech {
	text: string;
	/** Null until the computer has told which it has. */
	voices: Voice[] | null;
	work: { kind: Work; share: number } | null;
	isPlaying: boolean;
	error: string | null;
}

/** Lives outside the panel, so looking at another tab loses nothing. */
export const useSpeech = create<Speech>()(() => ({ text: "", voices: null, work: null, isPlaying: false, error: null }));

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "That didn't work. Try again.");

let isLoading = false;

export async function loadVoices(): Promise<void> {
	if (isLoading || useSpeech.getState().voices) return;
	isLoading = true;
	try {
		useSpeech.setState({ voices: await listVoices(), error: null });
	} catch (error) {
		useSpeech.setState({ error: messageOf(error) });
	} finally {
		isLoading = false;
	}
}

export const currentVoice = ({ voices, voiceId }: { voices: readonly Voice[] | null; voiceId: string | null }) =>
	voices && pickVoice({ voices, voiceId, language: guessLanguage() });

/** The last sound that was made, so what was listened to is added without making it again. */
let last: { key: string; sound: Sound } | null = null;

function asked() {
	const { voiceId, rate } = useSpeechSettings.getState();
	const { text, voices } = useSpeech.getState();
	const voice = currentVoice({ voices, voiceId });
	return { text, voiceId: voice?.id, rate, key: JSON.stringify([text, voice?.id, rate]) };
}

let running: AbortController | null = null;

async function work({ kind, run }: { kind: Work; run: (options: { signal: AbortSignal; onProgress: (share: number) => void }) => Promise<void> }): Promise<void> {
	if (running) return;
	const stop = new AbortController();
	running = stop;
	stopPlaying();
	useSpeech.setState({ work: { kind, share: 0 }, error: null });
	try {
		await run({ signal: stop.signal, onProgress: (share) => useSpeech.setState({ work: { kind, share } }) });
	} catch (error) {
		if (!(error instanceof ReadingStoppedError)) useSpeech.setState({ error: messageOf(error) });
	} finally {
		running = null;
		useSpeech.setState({ work: null });
	}
}

let player: HTMLAudioElement | null = null;

export function stopPlaying(): void {
	if (!player) return;
	player.pause();
	URL.revokeObjectURL(player.src);
	player = null;
	useSpeech.setState({ isPlaying: false });
}

export function stopReading(): void {
	running?.abort();
	stopPlaying();
}

export const listenToText = ({ editor }: { editor: EditorCore }) =>
	work({
		kind: "listen",
		run: async (options) => {
			const { key, ...wanted } = asked();
			const sound = last?.key === key ? last.sound : await speakText({ ...wanted, ...options });
			last = { key, sound };
			editor.playback.pause();
			player = new Audio(URL.createObjectURL(new Blob([writeWave(sound)], { type: "audio/wav" })));
			player.onended = stopPlaying;
			useSpeech.setState({ isPlaying: true });
			await player.play().catch((error: unknown) => {
				stopPlaying();
				throw error;
			});
		},
	});

export const addText = ({ editor }: { editor: EditorCore }) =>
	work({
		kind: "add",
		run: async (options) => {
			const { key, ...wanted } = asked();
			await readTextAloud({ editor, ...wanted, ...options, sound: last?.key === key ? last.sound : undefined });
			toast.success("Added at the playhead.");
		},
	});

const count = (amount: number, one: string, more: string) => `${amount} ${amount === 1 ? one : more}`;

export const addTitles = ({ editor }: { editor: EditorCore }) =>
	work({
		kind: "titles",
		run: async (options) => {
			const { voiceId, rate } = asked();
			const { clips, faster, late, silent } = await readTitlesAloud({ editor, voiceId, rate, ...options });
			const notes = [
				faster > 0 && `${count(faster, "text was", "texts were")} read faster to fit.`,
				late > 0 && `${count(late, "starts", "start")} a little later than on screen.`,
				silent > 0 && `${count(silent, "text was", "texts were")} left out, as this voice can't read ${silent === 1 ? "it" : "them"}.`,
			].filter((note) => note !== false);
			toast.success(`Added ${count(clips.length, "clip", "clips")}.`, notes.length > 0 ? { description: notes.join(" ") } : undefined);
		},
	});
