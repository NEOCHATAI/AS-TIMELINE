import type { Voice } from "./host";

const languageNames = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["en"], { type: "language" }) : null;

function languageName(language: string): string {
	try {
		return languageNames?.of(language) ?? language;
	} catch {
		return language;
	}
}

export const voiceLabel = ({ name }: Voice) => name.replace(/^Microsoft /, "").replace(/ Desktop$/, "");

/** The voice that was picked, or else one that speaks the language of the computer. */
export function pickVoice({ voices, voiceId, language }: { voices: readonly Voice[]; voiceId: string | null; language: string }): Voice | null {
	return (
		voices.find(({ id }) => id === voiceId) ??
		voices.find((voice) => voice.language.toLowerCase().split("-")[0] === language) ??
		voices[0] ??
		null
	);
}

export interface VoiceGroup {
	language: string;
	voices: Voice[];
}

/** Voices by language, the language of `first` on top. */
export function groupVoices({ voices, first }: { voices: readonly Voice[]; first: string }): VoiceGroup[] {
	const groups = new Map<string, Voice[]>();
	for (const voice of voices) groups.set(voice.language, [...(groups.get(voice.language) ?? []), voice]);
	const isFirst = (language: string) => Number(language.toLowerCase().split("-")[0] === first);
	return [...groups]
		.map(([code, own]) => ({ code, language: languageName(code), voices: own }))
		.sort((a, b) => isFirst(b.code) - isFirst(a.code) || a.language.localeCompare(b.language))
		.map(({ language, voices: own }) => ({ language, voices: own }));
}
