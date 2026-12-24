// Agent tools for editing by text: the script, filler words, and reading aloud.

import { correctQuote, cutFillers, cutQuotes, listFillers, type Quote, readScript, transcribeScript } from "@/script-edit/actions";
import { listVoices, readTextAloud, readTitlesAloud } from "@/speech/actions";
import type { TranscriptionLanguage } from "@/transcription/types";
import { mediaTime } from "@/wasm";
import { core, describeClipById, describeTimeline, findClip, type Handler, handler, requireProject, toSeconds } from "./project-access";

const ticksToSeconds = (ticks: number) => toSeconds(mediaTime({ ticks: Math.round(ticks) }));

const describeScript = () => {
	const { sentences, hasUnheardClips } = readScript({ editor: core() });
	return { sentences, ...(hasUnheardClips && { note: "Some clips haven't been listened to yet. Call transcribe_script for those." }) };
};

export const scriptHandlers: Record<string, Handler> = {
	transcribe_script: handler<{ language?: TranscriptionLanguage; again?: boolean; withMusic?: boolean }>(async (options) => {
		requireProject();
		const { words, music } = await transcribeScript({ editor: core(), ...options });
		return { wordsFound: words, ...(music.length > 0 && { leftOutAsMusic: music }), ...describeScript() };
	}),

	get_script: handler(() => {
		requireProject();
		return describeScript();
	}),

	cut_words: handler<{ quotes: Quote[] }>(({ quotes }) => {
		requireProject();
		const { words, seconds } = cutQuotes({ editor: core(), quotes });
		return { wordsCut: words, secondsShorter: seconds, ...describeScript() };
	}),

	correct_word: handler<{ word: string; correct: string; at?: number }>(({ word, correct, at }) => {
		requireProject();
		return { corrected: correctQuote({ editor: core(), quote: { text: word, at }, text: correct }) };
	}),

	find_filler_words: handler<{ withPhrases?: boolean }>(({ withPhrases }) => {
		requireProject();
		return listFillers({ editor: core(), withPhrases }).map(({ id, kind, text, isMaybe, before, after, start, end }) => ({
			id,
			kind,
			text: text || "[sound]",
			context: `${before} [${text || "sound"}] ${after}`.trim(),
			start: ticksToSeconds(start),
			end: ticksToSeconds(end),
			...(isMaybe && { isMaybe }),
		}));
	}),

	cut_filler_words: handler<{ ids?: string[]; withPhrases?: boolean }>((options) => {
		requireProject();
		const { fillers, words, seconds } = cutFillers({ editor: core(), ...options });
		return { fillersCut: fillers, wordsCut: words, secondsShorter: seconds, ...describeScript() };
	}),

	list_voices: handler(() => listVoices()),

	read_aloud: handler<{ text: string; at?: number; voiceId?: string; rate?: number }>(async (options) => {
		requireProject();
		const { clip } = await readTextAloud({ editor: core(), ...options });
		return describeClipById(clip.elementId);
	}),

	read_titles_aloud: handler<{ elementIds?: string[]; voiceId?: string; rate?: number }>(async ({ elementIds, ...options }) => {
		requireProject();
		const chosen = elementIds?.map((elementId) => ({ trackId: findClip(elementId).track.id, elementId }));
		const { clips, faster, late, silent } = await readTitlesAloud({ editor: core(), chosen, ...options });
		return { clipsAdded: clips.length, readFaster: faster, startLater: late, leftOut: silent, timeline: describeTimeline() };
	}),
};
