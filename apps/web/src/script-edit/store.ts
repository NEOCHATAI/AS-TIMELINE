import { toast } from "sonner";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { EditorCore } from "@/core";
import { TranscriptionCancelledError } from "@/services/transcription/service";
import { guessLanguage } from "@/transcription/guess-language";
import type { TranscriptionLanguage } from "@/transcription/types";
import { type ListenProgress, transcribeScript } from "./listen";

interface ScriptSettings {
	/** Null until one is picked: then it is the language of the computer. */
	language: TranscriptionLanguage | null;
	showCut: boolean;
}

export const useScriptSettings = create<ScriptSettings>()(persist((): ScriptSettings => ({ language: null, showCut: true }), { name: "script" }));

export const spokenLanguage = ({ language }: ScriptSettings): TranscriptionLanguage => language ?? guessLanguage();

interface Listening {
	/** Null while nothing is being listened to. */
	progress: ListenProgress | null;
	error: string | null;
	/** Files left out because they sound like music. */
	music: string[];
}

/** Lives outside the panel, so looking at another tab doesn't stop it. */
export const useListening = create<Listening>()(() => ({ progress: null, error: null, music: [] }));

let running: AbortController | null = null;

export async function startListening({ editor, again, withMusic }: { editor: EditorCore; again?: boolean; withMusic?: boolean }): Promise<void> {
	if (running) return;
	const stop = new AbortController();
	running = stop;
	useListening.setState({ progress: { message: "Getting ready", share: 0 }, error: null, music: [] });
	try {
		const { words, music } = await transcribeScript({
			editor,
			language: spokenLanguage(useScriptSettings.getState()),
			again,
			withMusic,
			signal: stop.signal,
			onProgress: (progress) => useListening.setState({ progress }),
		});
		useListening.setState({ music });
		if (words > 0) toast.success("The script is ready.");
	} catch (error) {
		if (!(error instanceof TranscriptionCancelledError)) {
			useListening.setState({ error: error instanceof Error ? error.message : "That didn't work. Try again." });
		}
	} finally {
		running = null;
		useListening.setState({ progress: null });
	}
}

export const stopListening = () => running?.abort();
