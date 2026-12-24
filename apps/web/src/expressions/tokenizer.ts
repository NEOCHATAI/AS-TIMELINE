import { ExpressionError } from "./problem";

export interface Token {
	kind: "number" | "text" | "name" | "symbol" | "end";
	/** As it was typed; for text, without the quotes. */
	text: string;
	at: number;
	/** The first thing on its line, which also ends the line before it. */
	startsLine: boolean;
}

/** "Math." is skipped, so formulas copied from After Effects work as they are. */
const SKIPPED = /(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|Math\s*\.)+/y;

const PATTERNS: ReadonlyArray<{ kind: Token["kind"]; pattern: RegExp }> = [
	{ kind: "number", pattern: /(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/iy },
	{ kind: "name", pattern: /[a-z_$][\w$]*/iy },
	{ kind: "text", pattern: /"[^"\n]*"|'[^'\n]*'|“[^”\n]*”/y },
	{ kind: "symbol", pattern: /===|!==|\*\*|==|!=|<=|>=|&&|\|\||[-+*/%^<>!?:=(),;]/y },
];

function matchAt({ pattern, source, at }: { pattern: RegExp; source: string; at: number }): string {
	pattern.lastIndex = at;
	return pattern.exec(source)?.[0] ?? "";
}

function readToken({ source, at, startsLine }: { source: string; at: number; startsLine: boolean }) {
	for (const { kind, pattern } of PATTERNS) {
		const raw = matchAt({ pattern, source, at });
		if (!raw) continue;
		const text = kind === "text" ? raw.slice(1, -1) : raw;
		return { token: { kind, text, at, startsLine } satisfies Token, end: at + raw.length };
	}
	if (/["'“]/.test(source[at])) {
		throw new ExpressionError({ message: "This text is missing its closing quote", at });
	}
	throw new ExpressionError({ message: `"${source[at]}" doesn't belong in a formula`, at });
}

/** Cuts a formula into numbers, names and signs. The last token is always "end". */
export function tokenize({ source }: { source: string }): Token[] {
	const tokens: Token[] = [];
	let at = 0;
	while (true) {
		const skipped = matchAt({ pattern: SKIPPED, source, at });
		at += skipped.length;
		const startsLine = tokens.length === 0 || skipped.includes("\n");
		if (at >= source.length) {
			tokens.push({ kind: "end", text: "", at: source.length, startsLine: true });
			return tokens;
		}
		const { token, end } = readToken({ source, at, startsLine });
		tokens.push(token);
		at = end;
	}
}
