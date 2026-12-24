import { EXPRESSION_FUNCTIONS, EXPRESSION_NAMES, type ExpressionFunction } from "./functions";
import { ExpressionError } from "./problem";
import type { ExpressionScope } from "./scope";
import { type Token, tokenize } from "./tokenizer";

/** Long enough for any sensible formula, short enough that a pasted book can't slow a frame down. */
export const MAX_EXPRESSION_LENGTH = 2000;
const MAX_NESTING = 50;

/** One piece of a formula, ready to run. True and false are 1 and 0. */
type Step = (scope: ExpressionScope, locals: number[]) => number;
export type CompiledExpression = (scope: ExpressionScope) => number;

const DECLARATIONS = new Set(["let", "const", "var"]);

const BINARY: Readonly<Record<string, { level: number; build: (a: Step, b: Step) => Step }>> = {
	"||": { level: 1, build: (a, b) => (s, l) => a(s, l) || b(s, l) },
	"&&": { level: 2, build: (a, b) => (s, l) => a(s, l) && b(s, l) },
	"==": { level: 3, build: (a, b) => (s, l) => Number(a(s, l) === b(s, l)) },
	"===": { level: 3, build: (a, b) => (s, l) => Number(a(s, l) === b(s, l)) },
	"!=": { level: 3, build: (a, b) => (s, l) => Number(a(s, l) !== b(s, l)) },
	"!==": { level: 3, build: (a, b) => (s, l) => Number(a(s, l) !== b(s, l)) },
	"<": { level: 4, build: (a, b) => (s, l) => Number(a(s, l) < b(s, l)) },
	"<=": { level: 4, build: (a, b) => (s, l) => Number(a(s, l) <= b(s, l)) },
	">": { level: 4, build: (a, b) => (s, l) => Number(a(s, l) > b(s, l)) },
	">=": { level: 4, build: (a, b) => (s, l) => Number(a(s, l) >= b(s, l)) },
	"+": { level: 5, build: (a, b) => (s, l) => a(s, l) + b(s, l) },
	"-": { level: 5, build: (a, b) => (s, l) => a(s, l) - b(s, l) },
	"*": { level: 6, build: (a, b) => (s, l) => a(s, l) * b(s, l) },
	"/": { level: 6, build: (a, b) => (s, l) => a(s, l) / b(s, l) },
	"%": { level: 6, build: (a, b) => (s, l) => a(s, l) % b(s, l) },
};

const quoteList = (words: readonly string[]) =>
	`${words.slice(0, -1).map((word) => `"${word}"`).join(", ")} or "${words[words.length - 1]}"`;

function describeCounts({ counts }: { counts: readonly number[] }): string {
	const least = counts[0];
	const most = counts[counts.length - 1];
	if (least === most) return `${most} ${most === 1 ? "number" : "numbers"}`;
	return counts.length === 2 ? `${least} or ${most} numbers` : `${least} to ${most} numbers`;
}

class Parser {
	private readonly tokens: Token[];
	private index = 0;
	private nesting = 0;
	private callCount = 0;
	/** Where each name of the formula's own lives in `locals`. */
	private readonly names = new Map<string, number>();
	private readonly lines: Step[] = [];

	constructor({ source }: { source: string }) {
		this.tokens = tokenize({ source });
	}

	/** Every line fills one local, so nothing is worked out twice; the last line is the answer. */
	parse(): CompiledExpression {
		while (true) {
			while (this.isSymbol(";")) this.index++;
			if (this.peek().kind === "end") break;
			this.parseLine();
			const next = this.peek();
			if (!next.startsLine && next.text !== ";") this.failAt(next);
		}
		const { lines } = this;
		if (lines.length === 0) throw new ExpressionError({ message: "The formula is empty", at: 0 });
		if (lines.length === 1) return (scope) => lines[0](scope, []);
		return (scope) => {
			const locals: number[] = [];
			for (const line of lines) locals.push(line(scope, locals));
			return locals[locals.length - 1];
		};
	}

	private parseLine(): void {
		const isDeclared = this.peek().kind === "name" && DECLARATIONS.has(this.peek().text);
		if (isDeclared) this.index++;
		const name = this.peek();
		const isNamed = name.kind === "name" && this.isSymbol("=", 1);
		if (!isDeclared && !isNamed) {
			this.lines.push(this.parseChoice());
			return;
		}
		if (!isNamed) {
			throw new ExpressionError({
				message: "A name and = should come here",
				at: name.at,
				hint: "For example: let size = 20;",
			});
		}
		const key = name.text.toLowerCase();
		if (EXPRESSION_NAMES.has(key) || EXPRESSION_FUNCTIONS.has(key)) {
			throw new ExpressionError({
				message: `"${name.text}" already means something`,
				at: name.at,
				hint: "Pick another name.",
			});
		}
		this.index += 2;
		this.lines.push(this.parseChoice());
		this.names.set(key, this.lines.length - 1);
	}

	/** Anything that can stand between brackets: a sum, a comparison, or test ? a : b. */
	private parseChoice(): Step {
		return this.nested(() => {
			const test = this.parseBinary({ level: 1 });
			if (!this.isSymbol("?")) return test;
			this.index++;
			const whenTrue = this.parseChoice();
			this.expect({ symbol: ":", missing: 'After "?" there should be a ":" and what to use otherwise' });
			const whenFalse = this.parseChoice();
			return (scope, locals) => (test(scope, locals) ? whenTrue(scope, locals) : whenFalse(scope, locals));
		});
	}

	private parseBinary({ level }: { level: number }): Step {
		let left = this.parseSign();
		while (true) {
			const operator = this.peek().kind === "symbol" ? BINARY[this.peek().text] : undefined;
			if (!operator || operator.level < level) return left;
			this.index++;
			left = operator.build(left, this.parseBinary({ level: operator.level + 1 }));
		}
	}

	private parseSign(): Step {
		const { kind, text } = this.peek();
		if (kind !== "symbol" || !(text === "-" || text === "+" || text === "!")) return this.parsePower();
		this.index++;
		const inner = this.nested(() => this.parseSign());
		if (text === "+") return inner;
		return text === "-"
			? (scope, locals) => -inner(scope, locals)
			: (scope, locals) => (inner(scope, locals) ? 0 : 1);
	}

	/** Right to left, and before a minus in front: -2 ^ 2 is -4, as on paper. */
	private parsePower(): Step {
		const base = this.parseValue();
		if (!this.isSymbol("^") && !this.isSymbol("**")) return base;
		this.index++;
		const exponent = this.nested(() => this.parseSign());
		return (scope, locals) => base(scope, locals) ** exponent(scope, locals);
	}

	private parseValue(): Step {
		const token = this.peek();
		if (token.kind === "number") {
			this.index++;
			const value = Number(token.text);
			return () => value;
		}
		if (token.kind === "name") return this.parseName();
		if (this.isSymbol("(")) {
			this.index++;
			const inner = this.parseChoice();
			this.expect({ symbol: ")", missing: 'A closing ")" is missing' });
			return inner;
		}
		if (token.kind === "text") {
			throw new ExpressionError({
				message: `"${token.text}" is text, and a number should come here`,
				at: token.at,
			});
		}
		return this.failAt(token);
	}

	private parseName(): Step {
		const token = this.peek();
		this.index++;
		const key = token.text.toLowerCase();
		const isCall = this.isSymbol("(") && !this.peek().startsLine;
		const definition = EXPRESSION_FUNCTIONS.get(key);
		if (isCall && definition) return this.parseCall({ definition, at: token.at });

		const local = this.names.get(key);
		if (!isCall && local !== undefined) return (_, locals) => locals[local];
		const known = EXPRESSION_NAMES.get(key);
		if (!isCall && known) return known;

		if (definition) {
			throw new ExpressionError({
				message: `${definition.name} needs brackets after it`,
				at: token.at,
				hint: definition.words ? `For example: ${definition.name}("${definition.words[0]}")` : "",
			});
		}
		if (known || local !== undefined) {
			throw new ExpressionError({
				message: `"${token.text}" is a number, so it can't have brackets after it`,
				at: token.at,
				hint: "Put a * in between to multiply.",
			});
		}
		throw new ExpressionError({
			message: `A formula doesn't know "${token.text}"`,
			at: token.at,
			hint: key === "if" || key === "else" ? "To choose, write: time > 1 ? 10 : 0" : "",
		});
	}

	private parseCall({ definition, at }: { definition: ExpressionFunction; at: number }): Step {
		const { name, counts, words, run } = definition;
		const callIndex = this.callCount++;
		const steps: Step[] = [];
		this.index++;
		while (!this.isSymbol(")")) {
			if (steps.length > 0) this.expect({ symbol: ",", missing: `${name} is missing its closing ")"` });
			steps.push(words ? this.parseWord({ name, words }) : this.parseChoice());
		}
		this.index++;
		if (!counts.includes(steps.length)) {
			throw new ExpressionError({
				message: words
					? `${name} takes one word, not ${steps.length}`
					: `${name} needs ${describeCounts({ counts })}, not ${steps.length}`,
				at,
			});
		}
		return (scope, locals) => run({ args: steps.map((step) => step(scope, locals)), scope, callIndex });
	}

	private parseWord({ name, words }: { name: string; words: readonly string[] }): Step {
		const token = this.peek();
		const place = token.kind === "text" ? words.indexOf(token.text.trim().toLowerCase()) : -1;
		if (place < 0) {
			throw new ExpressionError({
				message: token.kind === "end" ? `${name} isn't finished` : `${name} doesn't know ${token.kind === "text" ? `"${token.text}"` : token.text}`,
				at: token.at,
				hint: `Use ${quoteList(words)}, with the quotes.`,
			});
		}
		this.index++;
		return () => place;
	}

	private nested(parse: () => Step): Step {
		if (this.nesting >= MAX_NESTING) {
			throw new ExpressionError({
				message: "Too many things inside each other",
				at: this.peek().at,
				hint: "Give parts a name first: let size = 20;",
			});
		}
		this.nesting++;
		const step = parse();
		this.nesting--;
		return step;
	}

	private peek(ahead = 0): Token {
		return this.tokens[Math.min(this.index + ahead, this.tokens.length - 1)];
	}

	private isSymbol(symbol: string, ahead = 0): boolean {
		const { kind, text } = this.peek(ahead);
		return kind === "symbol" && text === symbol;
	}

	private expect({ symbol, missing }: { symbol: string; missing: string }): void {
		if (!this.isSymbol(symbol)) throw new ExpressionError({ message: missing, at: this.peek().at });
		this.index++;
	}

	private failAt(token: Token): never {
		const previous = this.tokens[this.index - 1];
		if (token.kind === "end") {
			throw new ExpressionError({ message: `Something is missing after "${previous?.text ?? ""}"`, at: token.at });
		}
		throw new ExpressionError({
			message: previous ? `"${token.text}" can't come after "${previous.text}"` : `A formula can't start with "${token.text}"`,
			at: token.at,
			hint: token.text === "=" ? "To compare two numbers, use ==" : "",
		});
	}
}

/** Reads a formula once, so running it on every frame is cheap. Throws an ExpressionError. */
export function parseExpression({ source }: { source: string }): CompiledExpression {
	if (source.length > MAX_EXPRESSION_LENGTH) {
		throw new ExpressionError({
			message: `This formula is too long. It can have up to ${MAX_EXPRESSION_LENGTH} characters`,
			at: MAX_EXPRESSION_LENGTH,
		});
	}
	return new Parser({ source }).parse();
}
