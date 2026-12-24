// Finds "um", stutters and phrases people say without meaning anything by them.

import type { TranscriptionLanguage } from "@/transcription/types";
import { TICKS_PER_SECOND } from "@/wasm";
import type { ScriptWord } from "./types";

export type FillerKind = "um" | "repeat" | "phrase" | "sound";

export interface Filler {
	/** The keys of its words: stays the same while they are on the timeline. */
	id: string;
	kind: FillerKind;
	/** The words to cut. Of a repeat, all but the last time it is said. */
	keys: string[];
	/** What is said, or empty for a sound without a word. */
	text: string;
	/** Worth a listen first: it could be meant. */
	isMaybe: boolean;
	/** A few words on both sides. */
	before: string;
	after: string;
	/** Ticks on the timeline. */
	start: number;
	end: number;
}

const CONTEXT_WORDS = 4;
const REPEAT_SECONDS = 1.2;
const PAUSE_SECONDS = 0.2;

/** Sounds of thinking. In some languages the same letters are a real word, such as "um" in German. */
const HESITATIONS: Partial<Record<TranscriptionLanguage, RegExp>> = {
	en: /^(u+h*m+|u+h+|e+r+m*|e+h+m*|h+m+|m+h*m+|a+h+m+)$/,
	de: /^(ä+h*m*|ö+h*m*|e+h+m+|h+m+|m+h*m+)$/,
	fr: /^(e+u+h+|h+e+u+|h+u*m+|m+h*m+)$/,
	es: /^(e+h+|e+h*m+|h*m+|a+h+m+)$/,
	pt: /^(h+u*m+|a+h*n+|h+ã+|e+h+m*|m+h*m+)$/,
	it: /^(e+h+m*|u+h*m+|m+h*m+|h+m+)$/,
	nl: /^(u+h+m*|e+h+m*|h+m+|m+h*m+)$/,
};
/** Letters that are hardly ever anything else. */
const ANY_HESITATION = /^(u+h+m*|h+m+|m+h*m+|e+h+m+|a+h+m+)$/;

/** Said twice on purpose often enough. */
const MEANT_TWICE = new Set("very really so no yes yeah yep nope bye ha haha hey hi hello wow far many much long more again knock okay ok right good never ever please wait go".split(" "));
/** Words people stumble over, which are never doubled in writing. */
const STUMBLED = new Set("i a an the to and we you he she it they are were in at of for with this these my our your his their but or if as be will would i'm it's we're there's what when how because don't".split(" "));

interface Phrase {
	words: string[];
	/** With these next to it, it means something. */
	notAfter?: RegExp;
	notBefore?: RegExp;
}

const PHRASES: readonly Phrase[] = [
	{ words: ["you", "know"], notAfter: /^(do|did|if|as|don't|didn't|would|should|must|let|what|how)$/, notBefore: /^(what|that|the|how|who|where|when|why|if|it|this|him|her|them|me|a|about|your|my)$/ },
	{ words: ["i", "mean"], notAfter: /^(what|that's|do|did|if|when|know|how)$/, notBefore: /^(it|that|to|by|the|this|you)$/ },
	{ words: ["like"], notAfter: /^(i|you|we|they|he|she|it|would|i'd|you'd|we'd|to|don't|didn't|do|did|really|look|looks|looked|feel|feels|felt|sound|sounds|sounded|seem|seems|something|things|just|more|stuff|not|people|much|also)$/ },
	{ words: ["sort", "of"], notAfter: /^(a|the|this|that|some|any|what|every|same)$/ },
	{ words: ["kind", "of"], notAfter: /^(a|the|this|that|some|any|what|every|same)$/ },
];

const bare = (text: string) => text.toLowerCase().replace(/[’`]/g, "'").replace(/[^\p{L}\p{N}'-]/gu, "").replace(/^['-]+|'+$/g, "");
const endsClause = (text: string) => /[,.!?;:…—-]["'”’)]?$/.test(text);

export function findFillers({
	words,
	language = "auto",
	withPhrases = false,
}: {
	words: readonly ScriptWord[];
	language?: TranscriptionLanguage | ((word: ScriptWord) => TranscriptionLanguage);
	/** Also "you know", "I mean", "like", "sort of" and "kind of". */
	withPhrases?: boolean;
}): Filler[] {
	const said = words.filter(({ isCut }) => !isCut);
	const spoken = said.filter(({ text }) => text);
	const plain = spoken.map(({ text }) => bare(text));
	const languageOf = typeof language === "function" ? language : () => language;
	const isTaken = new Set<string>();
	const found: Filler[] = [];

	const add = ({ from, count, kind, isMaybe }: { from: number; count: number; kind: FillerKind; isMaybe: boolean }) => {
		const cut = spoken.slice(from, from + count);
		if (cut.length === 0 || cut.some(({ key }) => isTaken.has(key))) return;
		for (const { key } of cut) isTaken.add(key);
		found.push(toFiller({ cut, spoken, from, until: from + count, kind, isMaybe }));
	};
	const pauseBetween = (index: number) => (index <= 0 || index >= spoken.length ? Number.POSITIVE_INFINITY : (spoken[index].start - spoken[index - 1].end) / TICKS_PER_SECOND);
	const isInOneClip = (from: number, until: number) => spoken.slice(from, until).every(({ clipId }) => clipId === spoken[from].clipId);

	for (let index = 0; index < spoken.length; index++) {
		const own = languageOf(spoken[index]);
		const isEnglish = own === "en" || own === "auto";
		if ((isEnglish ? HESITATIONS.en : (HESITATIONS[own] ?? ANY_HESITATION))?.test(plain[index])) {
			add({ from: index, count: 1, kind: "um", isMaybe: false });
			continue;
		}
		// "th- the": a word that was started and then said again.
		const next = plain[index + 1];
		if (/[-—–]["'”’]?$/.test(spoken[index].text) && next && plain[index].length > 0 && plain[index].length <= 4 && next.startsWith(plain[index].replace(/-+$/, "")) && pauseBetween(index + 1) < REPEAT_SECONDS) {
			add({ from: index, count: 1, kind: "repeat", isMaybe: false });
			continue;
		}
		const size = repeatAt({ plain, index });
		if (size > 0 && isInOneClip(index, index + size * 2) && pauseBetween(index + size) < REPEAT_SECONDS) {
			const [word] = plain.slice(index, index + 1);
			const isSentence = /[.!?…]["'”’)]?$/.test(spoken[index + size - 1].text);
			const isSure = size > 1 ? !isSentence : STUMBLED.has(word);
			if (!(size === 1 && (MEANT_TWICE.has(word) || /^\p{N}+$/u.test(word)))) add({ from: index, count: size, kind: "repeat", isMaybe: !isSure });
			continue;
		}
		if (!withPhrases || !isEnglish) continue;
		const phrase = PHRASES.find((candidate) => candidate.words.every((word, offset) => plain[index + offset] === word));
		if (!phrase) continue;
		const until = index + phrase.words.length;
		if (phrase.notAfter?.test(plain[index - 1] ?? "") && !endsClause(spoken[index - 1]?.text ?? "")) continue;
		if (phrase.notBefore?.test(plain[until] ?? "") && !endsClause(spoken[until - 1].text)) continue;
		// Set apart by a comma or a pause it is nearly always a filler.
		const isApart = endsClause(spoken[until - 1].text) || (index > 0 && endsClause(spoken[index - 1].text)) || pauseBetween(until) > PAUSE_SECONDS;
		add({ from: index, count: phrase.words.length, kind: "phrase", isMaybe: !isApart });
	}

	let from = 0;
	for (const word of said) {
		if (word.text) from++;
		else found.push(toFiller({ cut: [word], spoken, from, until: from, kind: "sound", isMaybe: true }));
	}
	return joinRepeats(found.toSorted((a, b) => a.start - b.start));
}

/** How many words are said again right after, up to three. */
function repeatAt({ plain, index }: { plain: readonly string[]; index: number }): number {
	for (const size of [3, 2, 1]) {
		if (index + size * 2 > plain.length) continue;
		const isRepeat = Array.from({ length: size }, (_, offset) => plain[index + offset] !== "" && plain[index + offset] === plain[index + size + offset]).every(Boolean);
		if (!isRepeat) continue;
		// "no no no no" is one word four times, not two words twice.
		const isOneWord = new Set(plain.slice(index, index + size)).size === 1;
		return isOneWord ? 1 : size;
	}
	return 0;
}

function toFiller({ cut, spoken, from, until, kind, isMaybe }: { cut: readonly ScriptWord[]; spoken: readonly ScriptWord[]; from: number; until: number; kind: FillerKind; isMaybe: boolean }): Filler {
	const text = (words: readonly ScriptWord[]) => words.map((word) => word.text).join(" ");
	return {
		id: cut.map(({ key }) => key).join(" "),
		kind,
		keys: cut.map(({ key }) => key),
		text: text(cut),
		isMaybe,
		before: text(spoken.slice(Math.max(0, from - CONTEXT_WORDS), from)),
		after: text(spoken.slice(until, until + CONTEXT_WORDS)),
		start: cut[0].start,
		end: cut[cut.length - 1].end,
	};
}

/** "I I I" is one thing to tick, not two. */
function joinRepeats(fillers: readonly Filler[]): Filler[] {
	const joined: Filler[] = [];
	for (const filler of fillers) {
		const last = joined.at(-1);
		const isNext = last?.kind === "repeat" && filler.kind === "repeat" && bare(last.text.split(" ").at(-1) ?? "") === bare(filler.text) && last.after.startsWith(filler.text);
		if (last && isNext) {
			joined[joined.length - 1] = {
				...last,
				id: `${last.id} ${filler.id}`,
				keys: [...last.keys, ...filler.keys],
				text: `${last.text} ${filler.text}`,
				isMaybe: last.isMaybe && filler.isMaybe,
				after: filler.after,
				end: filler.end,
			};
		} else joined.push(filler);
	}
	return joined;
}
