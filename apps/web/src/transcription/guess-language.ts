import { LANGUAGES, type LanguageCode } from "./languages";

/** The language of the computer, if speech recognition knows it. English otherwise. */
export function guessLanguage(): LanguageCode {
	const languages = typeof navigator === "undefined" ? [] : (navigator.languages ?? []);
	const wanted = languages.map((language) => language.slice(0, 2).toLowerCase());
	const code = wanted.find((language) => LANGUAGES.some((known) => known.code === language));
	return LANGUAGES.find((known) => known.code === code)?.code ?? "en";
}
