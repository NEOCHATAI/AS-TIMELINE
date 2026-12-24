// Splits lines into the smallest pieces that can move on their own without the
// text changing when it is put back together: kerning is kept in the positions,
// and letters that a font draws joined (fi, Arabic, emoji) stay one piece.

import { splitGraphemes } from "./wrap";

export interface TextCluster {
	text: string;
	/** Pen position from the start of the line, kerning included. */
	x: number;
	width: number;
	/** Which word of the line this belongs to; spaces belong to the word before. */
	word: number;
	isSpace: boolean;
}

/** Scripts whose letters join or reorder: these move a whole word at a time. */
const JOINED_SCRIPT =
	/[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Nko}\p{Script=Mongolian}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]/u;
const RIGHT_TO_LEFT = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
const PURE_RIGHT_TO_LEFT = /^[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{M}\s]+$/u;

export function isRightToLeft(line: string): boolean {
	return RIGHT_TO_LEFT.test(line);
}

/** The pieces before any check of how the font draws them. */
export function splitLine(line: string): string[] {
	if (line === "") return [];
	if (isRightToLeft(line)) {
		// Mixed directions reorder in ways only the whole line knows.
		return PURE_RIGHT_TO_LEFT.test(line) ? (line.match(/\S+|\s+/g) ?? []) : [line];
	}
	return (line.match(/\S+|\s+/g) ?? []).flatMap((word) => {
		if (/^\s/.test(word)) return [word];
		return JOINED_SCRIPT.test(word) ? [word] : splitGraphemes(word);
	});
}

export function placeClusters({
	pieces,
	measure,
}: {
	pieces: string[];
	measure: (text: string) => number;
}): TextCluster[] {
	const line = pieces.join("");
	const fromRight = isRightToLeft(line);
	const total = fromRight ? measure(line) : 0;
	const clusters: TextCluster[] = [];
	let before = "";
	let word = -1;
	let wasSpace = true;
	for (const text of pieces) {
		before += text;
		const isSpace = /^\s/.test(text);
		if (!isSpace && wasSpace) word++;
		wasSpace = isSpace;
		const width = measure(text);
		// Measuring up to and including this piece picks up the kerning before it.
		const end = measure(before);
		clusters.push({ text, x: fromRight ? total - end : end - width, width, word: Math.max(0, word), isSpace });
	}
	return clusters;
}

/** Joins the pieces from `from` to `to` (inclusive) into one. */
export function joinPieces({ pieces, from, to }: { pieces: string[]; from: number; to: number }): string[] {
	return [...pieces.slice(0, from), pieces.slice(from, to + 1).join(""), ...pieces.slice(to + 1)];
}
