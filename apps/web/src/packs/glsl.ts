// Reads GLSL as tokens, just far enough to move older shaders to GLSL ES 3.00
// and to put a ceiling on loops in files we didn't write.

import { PackError } from "./types";

export interface Token {
	kind: "id" | "num" | "punct" | "space" | "newline";
	text: string;
	/** Part of a preprocessor line. */
	directive: boolean;
}

export const MAX_SHADER_CHARS = 200_000;
/** Loop turns one pixel may take in an imported shader, over all its loops. */
export const MAX_LOOP_TURNS = 4096;

const TOKEN =
	/(\r\n|\n|\r)|([ \t\f\v]+)|(0[xX][0-9a-fA-F]+[uU]?|(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?(?:lf|LF|[fFuU])?)|([A-Za-z_]\w*)|(<<=|>>=|\+\+|--|<<|>>|<=|>=|==|!=|&&|\|\||\^\^|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|->|##|[^\w\s])/gy;

/** Comments become spaces; line breaks stay, so error lines still match. */
export function stripComments(source: string): string {
	return source.replace(/\/\*[\s\S]*?(?:\*\/|$)|\/\/(?:\\\r?\n|[^\r\n])*/g, (comment) =>
		comment.startsWith("//") ? "" : comment.replace(/[^\r\n]+/g, " "),
	);
}

/** WebGL always defines GL_ES, so what a file keeps for desktop GLSL goes. */
export function dropDesktopOnly(source: string): string {
	const open: Array<"kept" | "dropped" | "other"> = [];
	const lines = stripComments(source).split(/\r\n|\n|\r/);
	return lines
		.map((line) => {
			const [, word, name] = /^\s*#\s*(ifdef|ifndef|if|else|endif)\b\s*(\w*)/.exec(line) ?? [];
			const inside = open.at(-1);
			if (word === "ifdef" || word === "ifndef" || word === "if") {
				const isAbout = name === "GL_ES" && word !== "if";
				open.push(isAbout ? (word === "ifdef" ? "kept" : "dropped") : "other");
				if (isAbout) return "";
			} else if (word === "else" && inside !== undefined && inside !== "other") {
				open[open.length - 1] = inside === "kept" ? "dropped" : "kept";
				return "";
			} else if (word === "endif" && open.pop() !== "other") return "";
			return open.includes("dropped") ? "" : line;
		})
		.join("\n");
}

export function tokenize(source: string): Token[] {
	const text = stripComments(source).replace(/\\\r?\n/g, " ");
	const tokens: Token[] = [];
	let directive = false;
	let lineStart = true;
	TOKEN.lastIndex = 0;
	while (TOKEN.lastIndex < text.length) {
		const at = TOKEN.lastIndex;
		const match = TOKEN.exec(text);
		if (!match) throw new PackError(`it has a character that isn't valid in a shader near "${text.slice(at, at + 12)}"`);
		if (match[1] !== undefined) {
			directive = false;
			lineStart = true;
			tokens.push({ kind: "newline", text: "\n", directive: false });
			continue;
		}
		if (match[2] !== undefined) {
			tokens.push({ kind: "space", text: " ", directive });
			continue;
		}
		if (lineStart && match[0] === "#") directive = true;
		lineStart = false;
		tokens.push({
			kind: match[3] !== undefined ? "num" : match[4] !== undefined ? "id" : "punct",
			text: match[0],
			directive,
		});
	}
	return tokens;
}

export function printTokens(tokens: readonly Token[]): string {
	return tokens
		.map((token) => token.text)
		.join("")
		.replace(/[ \t]+\n/g, "\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

const isCode = (token: Token | undefined): token is Token =>
	token !== undefined && token.kind !== "space" && token.kind !== "newline";

/** Index of the next real token at or after `index`, outside directives. */
export function nextCode(tokens: readonly Token[], index: number): number {
	let i = index;
	while (i < tokens.length && (!isCode(tokens[i]) || tokens[i].directive)) i++;
	return i;
}

function previousCode(tokens: readonly Token[], index: number): number {
	let i = index;
	while (i >= 0 && !isCode(tokens[i])) i--;
	return i;
}

/** Index of the bracket that closes the one at `open`. */
export function closing(tokens: readonly Token[], open: number): number {
	const pairs: Record<string, string> = { "(": ")", "{": "}", "[": "]" };
	const wanted = pairs[tokens[open].text];
	let depth = 0;
	for (let i = open; i < tokens.length; i++) {
		if (tokens[i].directive !== tokens[open].directive) continue;
		if (tokens[i].text === tokens[open].text) depth++;
		else if (tokens[i].text === wanted && --depth === 0) return i;
	}
	throw new PackError(`a "${tokens[open].text}" is never closed`);
}

export function renameIdentifiers(tokens: Token[], names: ReadonlyMap<string, string>): void {
	for (let i = 0; i < tokens.length; i++) {
		if (tokens[i].kind !== "id") continue;
		const to = names.get(tokens[i].text);
		if (!to) continue;
		// `.xy` and struct members keep their names.
		const before = previousCode(tokens, i - 1);
		if (before >= 0 && tokens[before].text === ".") continue;
		tokens[i] = { ...tokens[i], text: to };
	}
}

/** Built-ins that GLSL ES 3.00 has and 1.00 doesn't, so older files define their own. */
const NEW_BUILTINS = new Set(
	"round roundEven trunc sinh cosh tanh asinh acosh atanh modf isnan isinf inverse transpose determinant outerProduct texture textureLod textureSize texelFetch textureGrad textureProj dFdx dFdy fwidth packHalf2x16 unpackHalf2x16 floatBitsToInt intBitsToFloat abs sign floor ceil fract mod min max clamp mix step smoothstep length distance dot cross normalize reflect refract pow exp log exp2 log2 sqrt inversesqrt sin cos tan asin acos atan radians degrees".split(" "),
);

/** Words GLSL ES 3.00 reserves that older files use as names. */
const NEW_KEYWORDS = new Set(
	"sample patch resource common partition active filter coherent restrict readonly writeonly noperspective subroutine centroid layout input output half fixed class this template union enum typedef goto cast namespace using sizeof extern external static inline noinline superp unsigned long short double interface public asm volatile atomic_uint switch case default".split(" "),
);

export const isReservedWord = (name: string) => NEW_KEYWORDS.has(name) || NEW_BUILTINS.has(name);

const TYPES = new Set(
	"void float int uint bool vec2 vec3 vec4 ivec2 ivec3 ivec4 bvec2 bvec3 bvec4 uvec2 uvec3 uvec4 mat2 mat3 mat4".split(" "),
);

/** Names defined at the top level: functions, and everything else. */
export function topLevelNames(tokens: readonly Token[]): { functions: Set<string>; others: Set<string> } {
	const functions = new Set<string>();
	const others = new Set<string>();
	let depth = 0;
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i];
		if (token.directive) continue;
		if (token.text === "{" || token.text === "(" || token.text === "[") depth++;
		if (token.text === "}" || token.text === ")" || token.text === "]") depth--;
		if (depth !== 0 || token.kind !== "id") continue;
		const before = previousCode(tokens, i - 1);
		if (before < 0 || tokens[before].kind !== "id" || tokens[before].directive) continue;
		const after = nextCode(tokens, i + 1);
		(tokens[after]?.text === "(" ? functions : others).add(token.text);
	}
	return { functions, others };
}

/** Gives names that clash with GLSL ES 3.00 a new spelling. */
export function avoidNewWords(tokens: Token[]): void {
	const names = new Map<string, string>();
	const { functions } = topLevelNames(tokens);
	for (const name of functions) {
		if (NEW_BUILTINS.has(name)) names.set(name, `pk_${name}`);
	}
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i];
		if (token.kind !== "id" || !NEW_KEYWORDS.has(token.text) || names.has(token.text)) continue;
		// Used as a name: straight after a type.
		const before = previousCode(tokens, i - 1);
		if (before >= 0 && TYPES.has(tokens[before].text)) names.set(token.text, `pk_${token.text}`);
	}
	if (names.size > 0) renameIdentifiers(tokens, names);
}

/**
 * GLSL ES 3.00 wants top-level values to be constant. Values worked out from
 * uniforms are declared empty and filled in by the returned statements.
 */
export function liftGlobals(tokens: Token[], isConstantName: (name: string) => boolean): string {
	const statements: string[] = [];
	let depth = 0;
	let start = 0;
	for (let i = 0; i < tokens.length; i++) {
		const { text, directive } = tokens[i];
		if (directive) {
			start = i + 1;
			continue;
		}
		if (text === "{" || text === "(") depth++;
		if (text === "}" || text === ")") {
			depth--;
			if (depth === 0 && text === "}") start = i + 1;
		}
		if (depth !== 0 || text !== ";") continue;
		const first = nextCode(tokens, start);
		start = i + 1;
		const type = tokens[first]?.text;
		if (!type || !TYPES.has(type)) continue;
		const name = nextCode(tokens, first + 1);
		const equals = nextCode(tokens, name + 1);
		if (tokens[name]?.kind !== "id" || tokens[equals]?.text !== "=") continue;
		const value = tokens.slice(equals + 1, i);
		if (value.every((token) => token.kind !== "id" || TYPES.has(token.text) || isConstantName(token.text))) continue;
		statements.push(`${tokens[name].text} =${printTokens(value).replace(/^(?! )/, " ")};`);
		for (let j = equals; j < i; j++) tokens[j] = { ...tokens[j], kind: "space", text: "" };
	}
	return statements.join(" ");
}

const MATHS = new Set(["+", "-", "*", "/", "<", ">", "<=", ">=", "==", "!="]);
const ASSIGNS = new Set(["=", "+=", "-=", "*=", "/="]);

/**
 * Desktop GLSL turns `2` into `2.0` by itself, WebGL refuses to compile. Whole
 * numbers next to something that is surely a float are written as one; in files
 * that already compile no such pair exists.
 */
export function writeFloats(tokens: Token[], uniforms: readonly string[]): void {
	const floats = new Set(uniforms);
	const whole = new Set<string>();
	const text = (index: number) => tokens[index]?.text ?? "";
	const bodies: Array<[number, number]> = [];
	for (let i = 0; i < tokens.length; i++) {
		if (tokens[i].directive || !TYPES.has(tokens[i].text)) continue;
		let name = nextCode(tokens, i + 1);
		if (tokens[name]?.kind !== "id") continue;
		if (tokens[i].text === "float" && text(nextCode(tokens, name + 1)) === "(") {
			const open = nextCode(tokens, closing(tokens, nextCode(tokens, name + 1)) + 1);
			if (text(open) === "{") bodies.push([open, closing(tokens, open)]);
			continue;
		}
		for (;;) {
			(tokens[i].text === "float" ? floats : whole).add(tokens[name].text);
			const comma = nextCode(tokens, name + 1);
			name = nextCode(tokens, comma + 1);
			if (text(comma) !== "," || tokens[name]?.kind !== "id" || TYPES.has(tokens[name].text)) break;
		}
	}
	for (const name of whole) floats.delete(name);
	const isFloat = (index: number, next: number) => index >= 0 && tokens[index].kind === "id" && floats.has(tokens[index].text) && !["(", "[", "."].includes(text(next));
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i];
		if (token.kind !== "num" || token.directive || !/^\d+$/.test(token.text)) continue;
		const before = previousCode(tokens, i - 1);
		const after = nextCode(tokens, i + 1);
		const left = previousCode(tokens, before - 1);
		const right = nextCode(tokens, after + 1);
		const isMember = text(previousCode(tokens, left - 1)) === ".";
		const beside = (MATHS.has(text(before)) || ASSIGNS.has(text(before))) && !isMember && isFloat(left, before);
		const returned = text(before) === "return" && text(after) === ";" && bodies.some(([open, close]) => i > open && i < close);
		if (beside || returned || (MATHS.has(text(after)) && isFloat(right, nextCode(tokens, right + 1)))) tokens[i] = { ...token, text: `${token.text}.0` };
	}
}

/** End of the statement that starts at `index` (its last token). */
function statementEnd(tokens: readonly Token[], index: number): number {
	const at = nextCode(tokens, index);
	const word = tokens[at]?.text;
	if (word === undefined) throw new PackError("the shader ends in the middle of a loop");
	if (word === "{") return closing(tokens, at);
	if (word === "for" || word === "while" || word === "if" || word === "switch") {
		const body = closing(tokens, nextCode(tokens, at + 1)) + 1;
		const end = statementEnd(tokens, body);
		const after = nextCode(tokens, end + 1);
		return word === "if" && tokens[after]?.text === "else" ? statementEnd(tokens, after + 1) : end;
	}
	if (word === "do") {
		const end = statementEnd(tokens, at + 1);
		const loop = nextCode(tokens, end + 1);
		return nextCode(tokens, closing(tokens, nextCode(tokens, loop + 1)) + 1);
	}
	for (let i = at; i < tokens.length; i++) {
		if (tokens[i].directive) continue;
		if (tokens[i].text === "(" || tokens[i].text === "{" || tokens[i].text === "[") i = closing(tokens, i);
		else if (tokens[i].text === ";") return i;
	}
	throw new PackError("the shader ends in the middle of a loop");
}

/** Turns of a plain `for (int i = 0; i < 12; i++)`, or null when it isn't one. */
function fixedTurns(header: string, constants: ReadonlyMap<string, number>): number | null {
	const match =
		/^\(\s*(?:int|float)\s+(\w+)\s*=\s*([-\w.]+)\s*;\s*(\w+)\s*(<=?|>=?)\s*([-\w.]+)\s*;\s*(?:(\w+)\s*(\+\+|--)|(\+\+|--)\s*(\w+)|(\w+)\s*([+-]=)\s*([\w.]+))\s*\)$/.exec(header.trim());
	if (!match) return null;
	const value = (text: string) => {
		const known = constants.get(text.replace(/^-/, ""));
		const number = known === undefined ? Number.parseFloat(text) : text.startsWith("-") ? -known : known;
		return /^-?[\d.]/.test(text) || known !== undefined ? number : Number.NaN;
	};
	const [from, to] = [value(match[2]), value(match[5])];
	const step = match[12] ? value(match[12]) : 1;
	const down = (match[7] ?? match[8] ?? match[11]).startsWith("-");
	const goingDown = match[4].startsWith(">");
	const names = [match[1], match[3], match[6] ?? match[9] ?? match[10]];
	if (![from, to, step].every(Number.isFinite) || step <= 0 || down !== goingDown || new Set(names).size !== 1) return null;
	return Math.max(0, Math.floor(Math.abs(to - from) / step) + 1);
}

/** Numbers given a name with #define or const. */
function namedNumbers(tokens: readonly Token[]): Map<string, number> {
	const text = printTokens(tokens);
	const found = new Map<string, number>();
	const seen = new Set<string>();
	for (const match of text.matchAll(/(?:#\s*define\s+(\w+)\s+|const\s+(?:int|float)\s+(\w+)\s*=\s*)\(?\s*(-?[\d.]+(?:e[+-]?\d+)?)\s*\)?\s*(?:;|\n|$)/gi)) {
		const name = match[1] ?? match[2];
		// Defined twice (behind #if): not a number we can rely on.
		if (seen.has(name)) found.delete(name);
		else found.set(name, Number(match[3]));
		seen.add(name);
	}
	return found;
}

/**
 * Makes sure no pixel can loop for long. Files whose loops are all short and
 * fixed are left alone; otherwise every loop counts its turns and gives up at
 * the limit. Returns true when a counter was added.
 */
export function limitLoops(tokens: Token[], counter = "pk_turns"): boolean {
	if (tokens.some((token) => token.directive && /^(for|while|do)$/.test(token.text))) {
		throw new PackError("it hides loops inside a #define, which can't be checked");
	}
	const constants = namedNumbers(tokens);
	const starts: Array<{ body: number; end: number }> = [];
	const tails = new Set<number>();
	let turns = 1;
	for (let i = 0; i < tokens.length; i++) {
		if (tokens[i].kind !== "id" || tokens[i].directive || tails.has(i)) continue;
		const word = tokens[i].text;
		if (word === "for" || word === "while") {
			const open = nextCode(tokens, i + 1);
			if (tokens[open]?.text !== "(") throw new PackError(`a "${word}" has no brackets after it`);
			const close = closing(tokens, open);
			const fixed = word === "for" ? fixedTurns(printTokens(tokens.slice(open, close + 1)), constants) : null;
			turns *= Math.max(1, fixed ?? Number.POSITIVE_INFINITY);
			const body = nextCode(tokens, close + 1);
			starts.push({ body, end: statementEnd(tokens, body) });
		} else if (word === "do") {
			turns = Number.POSITIVE_INFINITY;
			const body = nextCode(tokens, i + 1);
			const end = statementEnd(tokens, body);
			tails.add(nextCode(tokens, end + 1));
			starts.push({ body, end });
		}
	}
	if (turns <= MAX_LOOP_TURNS) return false;

	const guard = `if(++${counter}>${MAX_LOOP_TURNS})break;`;
	for (const { body, end } of starts) {
		if (tokens[body].text === "{") {
			tokens[body] = { ...tokens[body], text: `${tokens[body].text}${guard}` };
		} else {
			tokens[body] = { ...tokens[body], text: `{${guard}${tokens[body].text}` };
			tokens[end] = { ...tokens[end], text: `${tokens[end].text}}` };
		}
	}
	return true;
}

/** Constant names the shader itself declares: `const float A = 1.0` and #defines. */
export function constantNames(tokens: readonly Token[]): Set<string> {
	const names = new Set<string>();
	for (let i = 0; i < tokens.length; i++) {
		const before = previousCode(tokens, i - 1);
		const earlier = previousCode(tokens, before - 1);
		if (tokens[i].kind !== "id" || before < 0) continue;
		if (tokens[i].directive && tokens[before].text === "define") names.add(tokens[i].text);
		else if (earlier >= 0 && tokens[earlier].text === "const") names.add(tokens[i].text);
	}
	return names;
}

/** What to call a setting named `zoom_quickness` or `blurAmount`. */
export function humanize(name: string): string {
	const words = name
		.replace(/^(?:u|p|k)_(?=\w)/, "")
		.replace(/([a-z\d])([A-Z])/g, "$1 $2")
		.replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
		.replace(/[_\-.]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	const lowered = words
		.split(" ")
		.map((word) => (word.length > 1 && word === word.toUpperCase() && word.length <= 4 ? word : word.toLowerCase()))
		.join(" ");
	return lowered.charAt(0).toUpperCase() + lowered.slice(1);
}

const SMALL_WORDS = new Set(["a", "an", "and", "at", "by", "for", "from", "in", "of", "on", "or", "the", "to", "with"]);

export function titleCase(name: string): string {
	return name
		.replace(/([a-z\d])([A-Z])/g, "$1 $2")
		.replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
		.replace(/[_\-]+/g, " ")
		.replace(/\s+/g, " ")
		.trim()
		.split(" ")
		.map((word, index) => {
			if (index > 0 && SMALL_WORDS.has(word.toLowerCase())) return word.toLowerCase();
			return word.charAt(0).toUpperCase() + word.slice(1);
		})
		.join(" ");
}

export const slugify = (name: string) =>
	titleCase(name)
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, 40) || "item";

/** A short, stable fingerprint of some text (FNV-1a, twice). */
export function fingerprint(text: string): string {
	const run = (seed: number) => {
		let hash = seed;
		for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
		return hash.toString(36).padStart(7, "0");
	};
	return `${run(0x811c9dc5)}${run(0x9e3779b9).slice(-3)}`;
}
