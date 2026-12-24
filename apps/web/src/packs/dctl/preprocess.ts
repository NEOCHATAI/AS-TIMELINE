// The C preprocessor, as far as DCTL files use it.

import { stripComments, tokenize, type Token } from "../glsl";
import { PackError } from "../types";

interface Macro {
	params: string[] | null;
	body: Token[];
}

const MAX_TOKENS = 150_000;

const code = (tokens: readonly Token[]) => tokens.filter((token) => token.kind !== "space" && token.kind !== "newline");

/** Evaluates the condition of an #if: whole numbers, names and the usual operators. */
function evaluate(tokens: readonly Token[], macros: ReadonlyMap<string, Macro>): number {
	const items = code(tokens);
	let at = 0;
	const levels = [["||"], ["&&"], ["==", "!="], ["<", ">", "<=", ">="], ["+", "-"], ["*", "/", "%"]];
	const apply = (operator: string, a: number, b: number): number => {
		switch (operator) {
			case "||": return a || b ? 1 : 0;
			case "&&": return a && b ? 1 : 0;
			case "==": return Number(a === b);
			case "!=": return Number(a !== b);
			case "<": return Number(a < b);
			case ">": return Number(a > b);
			case "<=": return Number(a <= b);
			case ">=": return Number(a >= b);
			case "+": return a + b;
			case "-": return a - b;
			case "*": return a * b;
			case "/": return b ? Math.trunc(a / b) : 0;
			default: return b ? a % b : 0;
		}
	};
	const unary = (): number => {
		const token = items[at++];
		if (!token) return 0;
		if (token.text === "!") return unary() ? 0 : 1;
		if (token.text === "-") return -unary();
		if (token.text === "(") {
			const value = binary(0);
			at++;
			return value;
		}
		if (token.text === "defined") {
			const bracket = items[at]?.text === "(";
			const name = items[bracket ? at + 1 : at]?.text ?? "";
			at += bracket ? 3 : 1;
			return macros.has(name) ? 1 : 0;
		}
		if (token.kind === "num") return Number.parseInt(token.text) || 0;
		const macro = macros.get(token.text);
		return macro?.params === null ? evaluate(macro.body, new Map([...macros].filter(([name]) => name !== token.text))) : 0;
	};
	const binary = (level: number): number => {
		if (level === levels.length) return unary();
		let value = binary(level + 1);
		while (levels[level].includes(items[at]?.text ?? "")) {
			const operator = items[at++].text;
			value = apply(operator, value, binary(level + 1));
		}
		return value;
	};
	return binary(0);
}

function splitArguments(tokens: readonly Token[], open: number): { args: Token[][]; end: number } {
	const args: Token[][] = [[]];
	let depth = 0;
	for (let i = open; i < tokens.length; i++) {
		const { text } = tokens[i];
		if (text === "(" || text === "{" || text === "[") {
			if (depth++ === 0) continue;
		} else if (text === ")" || text === "}" || text === "]") {
			if (--depth === 0) return { args, end: i };
		} else if (text === "," && depth === 1) {
			args.push([]);
			continue;
		}
		args[args.length - 1].push(tokens[i]);
	}
	throw new PackError("a macro call is never closed");
}

function expand(tokens: readonly Token[], macros: ReadonlyMap<string, Macro>, budget: { left: number }, hidden: ReadonlySet<string> = new Set()): Token[] {
	const out: Token[] = [];
	for (let i = 0; i < tokens.length; i++) {
		if (--budget.left < 0) throw new PackError("its macros expand into too much code");
		const token = tokens[i];
		const macro = token.kind === "id" && !hidden.has(token.text) ? macros.get(token.text) : undefined;
		if (!macro) {
			out.push(token);
			continue;
		}
		const inner = new Set([...hidden, token.text]);
		if (macro.params === null) {
			out.push(...expand(macro.body, macros, budget, inner));
			continue;
		}
		let open = i + 1;
		while (tokens[open] && (tokens[open].kind === "space" || tokens[open].kind === "newline")) open++;
		if (tokens[open]?.text !== "(") {
			out.push(token);
			continue;
		}
		const { args, end } = splitArguments(tokens, open);
		const values = new Map(macro.params.map((name, index) => [name, expand(args[index] ?? [], macros, budget, hidden)]));
		const body = macro.body.flatMap((part) => (part.kind === "id" ? (values.get(part.text) ?? [part]) : [part]));
		out.push(...expand(body, macros, budget, inner));
		i = end;
	}
	return out;
}

/** Runs the directives and macros; returns only real code. */
export function preprocess(source: string): Token[] {
	const text = stripComments(source).replace(/\\\r?\n/g, " ");
	const macros = new Map<string, Macro>();
	const define = (name: string, value: string) => macros.set(name, { params: null, body: tokenize(value) });
	define("__RESOLVE_VER_MAJOR__", "19");
	define("__RESOLVE_VER_MINOR__", "0");

	const out: Token[] = [];
	const budget = { left: MAX_TOKENS };
	// One entry per open #if: is this branch on, and was any branch taken?
	const stack: Array<{ on: boolean; taken: boolean }> = [];
	const active = () => stack.every((entry) => entry.on);
	let pending: string[] = [];
	const flush = () => {
		if (pending.length === 0) return;
		out.push(...expand(tokenize(pending.join("\n")), macros, budget), { kind: "newline", text: "\n", directive: false });
		pending = [];
	};

	for (const line of text.split(/\r?\n/)) {
		const match = /^\s*#\s*(\w+)\s*(.*)$/.exec(line);
		if (!match) {
			if (active()) pending.push(line);
			continue;
		}
		flush();
		const [, word, rest] = match;
		if (word === "if" || word === "ifdef" || word === "ifndef") {
			const on =
				word === "if"
					? evaluate(tokenize(rest), macros) !== 0
					: macros.has(rest.trim().split(/\s/)[0]) === (word === "ifdef");
			stack.push({ on, taken: on });
		} else if (word === "elif" || word === "else") {
			const top = stack.at(-1);
			if (!top) throw new PackError(`it has an #${word} without an #if`);
			top.on = !top.taken && (word === "else" || evaluate(tokenize(rest), macros) !== 0);
			top.taken ||= top.on;
		} else if (word === "endif") {
			if (!stack.pop()) throw new PackError("it has an #endif without an #if");
		} else if (!active()) {
			continue;
		} else if (word === "define") {
			const parts = /^(\w+)(?:\(([^)]*)\))?\s*(.*)$/.exec(rest);
			if (!parts) throw new PackError("it has a #define this app can't read");
			const params = parts[2] === undefined ? null : parts[2].split(",").map((name) => name.trim()).filter(Boolean);
			const body = tokenize(parts[3]).map((token) => ({ ...token, directive: false }));
			if (body.some((token) => token.text === "#" || token.text === "##")) throw new PackError("it joins names in a macro (##)");
			macros.set(parts[1], { params, body });
		} else if (word === "undef") {
			macros.delete(rest.trim());
		} else if (word === "include") {
			throw new PackError(`it needs another file (#include ${rest.trim()})`);
		} else if (word === "error") {
			throw new PackError(`it stops itself with #error ${rest.trim()}`);
		} else if (word !== "pragma" && word !== "line") {
			throw new PackError(`it uses #${word}`);
		}
	}
	flush();
	if (stack.length > 0) throw new PackError("an #if is never closed");
	return code(out);
}
