// Breaks text into lines that fit a width. Line breaks already in the text stay.

const segmenter =
	typeof Intl !== "undefined" && "Segmenter" in Intl
		? new Intl.Segmenter(undefined, { granularity: "grapheme" })
		: null;

/** Characters as people see them: an emoji or an accented letter is one. */
export function splitGraphemes(text: string): string[] {
	return segmenter ? [...segmenter.segment(text)].map(({ segment }) => segment) : [...text];
}

// Chinese, Japanese and Thai have no spaces between words, so any character can break.
const BREAKS_ANYWHERE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/** Pieces a line can break between; each keeps the space that follows it. */
function breakable(paragraph: string): string[] {
	const words = paragraph.match(/\s*\S+\s*/g) ?? [];
	return words.flatMap((word) => (BREAKS_ANYWHERE.test(word) ? splitGraphemes(word) : [word]));
}

export function wrapLine({
	text,
	maxWidth,
	measure,
}: {
	text: string;
	maxWidth: number;
	measure: (text: string) => number;
}): string[] {
	if (maxWidth <= 0 || measure(text) <= maxWidth) return [text];
	const lines: string[] = [];
	let line = "";
	const push = () => {
		lines.push(line.trimEnd());
		line = "";
	};
	for (const piece of breakable(text)) {
		if (line && measure((line + piece).trimEnd()) > maxWidth) push();
		if (measure((line + piece).trimEnd()) <= maxWidth) {
			line += line ? piece : piece.trimStart();
			continue;
		}
		// One word wider than the box: split it.
		for (const letter of splitGraphemes(piece.trimStart())) {
			if (line && measure((line + letter).trimEnd()) > maxWidth) push();
			line += letter;
		}
	}
	if (line.trim()) push();
	return lines.length > 0 ? lines : [""];
}

export function wrapText({
	text,
	maxWidth,
	measure,
}: {
	text: string;
	maxWidth: number;
	measure: (text: string) => number;
}): string[] {
	return text.split("\n").flatMap((line) => wrapLine({ text: line, maxWidth, measure }));
}

/** Greedy wrap by character count, for captions. */
export function wrapByLength({ text, maxChars }: { text: string; maxChars: number }): string[] {
	return wrapText({ text, maxWidth: maxChars, measure: (value) => splitGraphemes(value).length });
}
