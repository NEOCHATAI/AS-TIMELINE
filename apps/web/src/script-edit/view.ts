// How the script is laid out, searched and followed. No screen needed.

import { TICKS_PER_SECOND } from "@/wasm";
import type { ScriptWord } from "./types";

export interface TextBlock {
	kind: "text";
	key: string;
	/** Ticks, for the time beside it. */
	start: number;
	words: ScriptWord[];
}

/** A long row of cut words, folded away. */
export interface CutBlock {
	kind: "cut";
	key: string;
	count: number;
}

const LONG_CUT = 12;
const LONGEST_PARAGRAPH = 80;
/** From here on, a paragraph ends with the sentence. */
const SHORTEST_PARAGRAPH = 25;
const PARAGRAPH_PAUSE = 2 * TICKS_PER_SECOND;
/** A word stays marked for this long into the pause after it. */
const LINGER = 0.25 * TICKS_PER_SECOND;

const endsSentence = (text: string) => /[.!?…。!?]["'”’»)]*$/u.test(text);

function startsParagraph({ words, next }: { words: readonly ScriptWord[]; next: ScriptWord }): boolean {
	const last = words.at(-1);
	if (!last) return false;
	if (words.length >= LONGEST_PARAGRAPH) return true;
	if (words.length >= SHORTEST_PARAGRAPH && endsSentence(last.text)) return true;
	if (last.isCut || next.isCut) return false;
	return next.mediaId !== last.mediaId || next.start - last.end >= PARAGRAPH_PAUSE;
}

export function toBlocks({ words, showCut, opened }: { words: readonly ScriptWord[]; showCut: boolean; opened: ReadonlySet<string> }): Array<TextBlock | CutBlock> {
	const blocks: Array<TextBlock | CutBlock> = [];
	let current: ScriptWord[] = [];
	const flush = () => {
		if (current.length === 0) return;
		const first = current.find(({ isCut }) => !isCut) ?? current[0];
		blocks.push({ kind: "text", key: current[0].key, start: first.start, words: current });
		current = [];
	};
	const add = (word: ScriptWord) => {
		if (startsParagraph({ words: current, next: word })) flush();
		current.push(word);
	};
	for (let index = 0; index < words.length; index++) {
		const word = words[index];
		if (!word.isCut) {
			add(word);
			continue;
		}
		let end = index;
		while (end < words.length && words[end].isCut) end++;
		const run = words.slice(index, end);
		index = end - 1;
		if (!showCut) continue;
		if (run.length > LONG_CUT && !opened.has(word.key)) {
			flush();
			blocks.push({ kind: "cut", key: word.key, count: run.filter(({ text }) => text).length });
		} else for (const cut of run) add(cut);
	}
	flush();
	return blocks;
}

const WITHOUT_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}、。,!?「」]/u;

/** Chinese, Japanese and Thai are written without spaces. */
export const hasSpaceBetween = ({ before, after }: { before: string; after: string }): boolean =>
	!(WITHOUT_SPACES.test(before.at(-1) ?? "") && WITHOUT_SPACES.test(after.at(0) ?? ""));

export function wordsToText(words: readonly ScriptWord[]): string {
	return words
		.filter(({ text }) => text)
		.reduce((all, { text }) => (all && hasSpaceBetween({ before: all, after: text }) ? `${all} ${text}` : all + text), "");
}

const plain = (text: string) =>
	text
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.toLocaleLowerCase()
		.replace(/[^\p{L}\p{N}]/gu, "");

/** The script as one line of plain letters. Made once, as it takes longer than searching it. */
export interface Searchable {
	text: string;
	/** For every letter of `text`, the place in the script of the word it belongs to. */
	owner: number[];
}

export function toSearchable(words: readonly ScriptWord[]): Searchable {
	const known = new Map<string, string>();
	const owner: number[] = [];
	let all = "";
	for (const [index, word] of words.entries()) {
		if (word.isCut || !word.text) continue;
		const text = known.get(word.text) ?? plain(word.text);
		known.set(word.text, text);
		if (!text) continue;
		const added = all && hasSpaceBetween({ before: all, after: text }) ? ` ${text}` : text;
		all += added;
		for (let i = 0; i < added.length; i++) owner.push(index);
	}
	return { text: all, owner };
}

/** Where some words are said, as [first, last] places in the script. Ignores capitals, accents and commas. */
export function searchWords({
	script: { text, owner },
	query,
	isWhole = false,
}: {
	script: Searchable;
	query: string;
	/** Only whole words: "plan" doesn't find "plant". */
	isWhole?: boolean;
}): Array<[first: number, last: number]> {
	const wanted = query.split(/\s+/).map(plain).filter(Boolean).join(" ");
	if (!wanted) return [];
	const found: Array<[number, number]> = [];
	for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + wanted.length)) {
		const end = at + wanted.length;
		const startsWord = at === 0 || text[at - 1] === " " || owner[at - 1] !== owner[at];
		const endsWord = end === text.length || owner[end] !== owner[end - 1];
		if (!isWhole || (startsWord && endsWord)) found.push([owner[at], owner[end - 1]]);
	}
	return found;
}

/** The word being said at a time. `words` has no cut words and is in order of start. */
export function findSpoken({ words, time }: { words: readonly ScriptWord[]; time: number }): ScriptWord | null {
	let low = 0;
	let high = words.length;
	while (low < high) {
		const half = (low + high) >> 1;
		if (words[half].start <= time) low = half + 1;
		else high = half;
	}
	const word = words[low - 1];
	return word && time < word.end + LINGER ? word : null;
}

/** The nearest word that isn't cut, `step` words on. Stays put at the ends. */
export function stepWord({ words, from, step }: { words: readonly ScriptWord[]; from: number; step: 1 | -1 }): number {
	for (let index = from + step; index >= 0 && index < words.length; index += step) if (!words[index].isCut) return index;
	return from;
}

export function formatTime(ticks: number): string {
	const total = Math.floor(ticks / TICKS_PER_SECOND);
	const [hours, minutes, seconds] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, String(total % 60).padStart(2, "0")];
	return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}` : `${minutes}:${seconds}`;
}
