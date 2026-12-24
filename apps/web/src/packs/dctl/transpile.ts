// Translates a per-pixel DCTL (a small C dialect) to GLSL. It parses the file
// properly and tracks types, because C mixes whole numbers and fractions
// freely and GLSL doesn't. Anything without a GLSL equivalent is refused by
// name rather than guessed at.

import { MAX_LOOP_TURNS, type Token } from "../glsl";
import { PackError } from "../types";
import { BUILTINS, CONSTANTS, SCALAR_TYPES, VECTOR_MAKERS } from "./builtins";
import { preprocess } from "./preprocess";

interface Type {
	/** GLSL name, a struct's name, or "texture". */
	base: string;
	/** Total length of an array, whatever its dimensions. */
	dims?: number[];
}

interface Value {
	text: string;
	type: Type;
	/** Safe in the initial value of a GLSL constant. */
	constant?: boolean;
	/** `{1, 2, 3}`, which only means something once its type is known. */
	list?: Value[];
	/** Rows picked so far out of an array with more dimensions. */
	partial?: { name: string; index: string; left: number[] };
}

interface FunctionInfo {
	returns: Type;
	params: Array<{ type: Type; pointer: boolean }>;
}

export interface DctlSetting {
	name: string;
	type: "float" | "int" | "bool" | "vec3";
}

export interface DctlProgram {
	glsl: string;
	entry: "pixel" | "texture" | "transition";
	/** The entry function's argument kinds, in order. */
	args: string[];
	returns: string;
}

const VECTORS: Record<string, { size: number; scalar: string }> = {
	vec2: { size: 2, scalar: "float" }, vec3: { size: 3, scalar: "float" }, vec4: { size: 4, scalar: "float" },
	ivec2: { size: 2, scalar: "int" }, ivec3: { size: 3, scalar: "int" }, ivec4: { size: 4, scalar: "int" },
};
const QUALIFIERS = new Set(
	"__DEVICE__ __CONSTANT__ __CONSTANT __CONSTANTREF__ __PRIVATE__ __THREAD__ static const inline __inline__ __inline register volatile signed".split(" "),
);
const isScalar = (type: Type) => !type.dims && ["float", "int", "uint", "bool"].includes(type.base);
const isVector = (type: Type) => !type.dims && type.base in VECTORS;
const spell = (text: string) => `d_${text.replace(/__+/g, (run) => `_${run.length}_`)}`;
const count = (type: Type) => (type.dims ?? []).reduce((total, size) => total * size, 1);
const glslType = (type: Type) => (type.base === "texture" ? "int" : type.base);

const PRECEDENCE: string[][] = [["||"], ["&&"], ["|"], ["^"], ["&"], ["==", "!="], ["<", ">", "<=", ">="], ["<<", ">>"], ["+", "-"], ["*", "/", "%"]];
const ASSIGN = new Set(["=", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<=", ">>="]);

class Transpiler {
	private at = 0;
	private scopes: Array<Map<string, { type: Type; pointer?: boolean; constant?: boolean }>> = [new Map()];
	private functions = new Map<string, FunctionInfo>();
	private structs = new Map<string, Array<{ name: string; type: Type }>>();
	private aliases = new Map<string, Type>();
	private returns: Type = { base: "void" };
	private later: string[] = [];
	private fixedTurns = 1;
	private hasOpenLoop = false;
	private entry: { name: string; info: FunctionInfo } | null = null;

	constructor(
		private readonly tokens: readonly Token[],
		settings: readonly DctlSetting[],
		enumerators: ReadonlyMap<string, number>,
		private readonly trusted: boolean,
	) {
		for (const setting of settings) this.scopes[0].set(setting.name, { type: { base: setting.type } });
		for (const constant of enumerators.keys()) this.scopes[0].set(constant, { type: { base: "int" }, constant: true });
	}

	// Reading tokens

	private peek(ahead = 0) {
		return this.tokens[this.at + ahead]?.text ?? "";
	}
	private take() {
		const token = this.tokens[this.at++];
		if (!token) throw new PackError("the file ends too early");
		return token.text;
	}
	private accept(text: string) {
		if (this.peek() !== text) return false;
		this.at++;
		return true;
	}
	private expect(text: string) {
		if (!this.accept(text)) {
			const near = this.tokens.slice(Math.max(0, this.at - 5), this.at + 3).map((token) => token.text).join(" ");
			throw new PackError(`"${text}" was expected near "${near}"`);
		}
	}
	private identifier() {
		const token = this.tokens[this.at];
		if (token?.kind !== "id") throw new PackError(`a name was expected but "${token?.text ?? "the end"}" was found`);
		return this.take();
	}

	// Types

	private isType(ahead = 0) {
		const word = this.peek(ahead);
		return word in SCALAR_TYPES || QUALIFIERS.has(word) || word === "struct" || this.structs.has(word) || this.aliases.has(word);
	}
	private type(): Type {
		while (QUALIFIERS.has(this.peek())) this.at++;
		this.accept("struct");
		const word = this.identifier();
		if (word === "unsigned" || word === "long") {
			this.accept("int");
			this.accept("long");
		}
		while (QUALIFIERS.has(this.peek())) this.at++;
		const alias = this.aliases.get(word);
		if (alias) return alias;
		if (this.structs.has(word)) return { base: spell(word) };
		const base = SCALAR_TYPES[word];
		if (!base) throw new PackError(`it uses a type with no equivalent here (${word})`);
		return { base };
	}
	private dimensions(type: Type): Type {
		const dims = [...(type.dims ?? [])];
		while (this.accept("[")) {
			if (this.accept("]")) dims.push(0);
			else {
				dims.push(this.constantInt());
				this.expect("]");
			}
		}
		return dims.length > 0 ? { ...type, dims } : type;
	}
	private constantInt(): number {
		const { text } = this.expression();
		const plain = text.replace(/[()\s]/g, "");
		const product = plain.split("*").map(Number);
		if (product.some((value) => !Number.isInteger(value) || value < 0)) throw new PackError(`it sizes an array with something other than a number (${text})`);
		return product.reduce((total, value) => total * value, 1);
	}

	// Conversions

	private find(id: string) {
		for (let i = this.scopes.length - 1; i >= 0; i--) {
			const found = this.scopes[i].get(id);
			if (found) return found;
		}
		return undefined;
	}
	private cast(value: Value, to: Type): string {
		if (value.list) return this.initial(value.list, to);
		const from = value.type;
		if (from.dims || to.dims) {
			if (from.base === to.base && count(from) === count(to)) return value.text;
			throw new PackError("it passes an array whose size doesn't match");
		}
		if (from.base === to.base) return value.text;
		if (to.base === "bool" && isScalar(from)) return from.base === "float" ? `(${value.text} != 0.0)` : `(${value.text} != 0${from.base === "uint" ? "u" : ""})`;
		if (isScalar(from) && isScalar(to)) return this.literal(value.text, to) ?? `${to.base}(${value.text})`;
		if (isVector(to) && (isScalar(from) || (isVector(from) && VECTORS[from.base].size === VECTORS[to.base].size))) return `${to.base}(${value.text})`;
		throw new PackError(`it uses a ${this.show(from)} where a ${this.show(to)} is needed`);
	}
	private literal(text: string, to: Type): string | null {
		if (to.base === "float" && /^\d+$/.test(text)) return `${text}.0`;
		return null;
	}
	private show(type: Type) {
		return type.base.replace(/^vec/, "float").replace(/^ivec/, "int").replace(/^d_/, "");
	}
	/** The common type of two operands. */
	private join(a: Type, b: Type): Type {
		if (a.dims || b.dims) throw new PackError("it does maths on a whole array");
		if (a.base === b.base && a.base !== "bool") return a;
		for (const [one, other] of [[a, b], [b, a]]) {
			if (!isVector(one)) continue;
			const { size, scalar } = VECTORS[one.base];
			const otherIsFloat = isVector(other) ? VECTORS[other.base].scalar === "float" : other.base === "float";
			if (isVector(other) && VECTORS[other.base].size !== size) break;
			if (isVector(other) || isScalar(other)) return { base: scalar === "float" || otherIsFloat ? `vec${size}` : `ivec${size}` };
		}
		if (isScalar(a) && isScalar(b)) {
			if (a.base === "float" || b.base === "float") return { base: "float" };
			return { base: a.base === "uint" || b.base === "uint" ? "uint" : "int" };
		}
		throw new PackError(`it combines a ${this.show(a)} with a ${this.show(b)}`);
	}
	/** `{...}` written out for a type, with missing entries as zero. */
	private initial(items: readonly Value[], type: Type): string {
		const zero = (of: Type): string => {
			if (of.dims) return this.initial([], of);
			const fields = [...this.structs].find(([id]) => spell(id) === of.base)?.[1];
			if (fields) return `${of.base}(${fields.map((field) => zero(field.type)).join(", ")})`;
			return of.base === "bool" ? "false" : of.base === "int" ? "0" : of.base === "uint" ? "0u" : of.base === "float" ? "0.0" : `${of.base}(0)`;
		};
		if (type.dims) {
			const item: Type = { base: type.base };
			const flat = (values: readonly Value[], dims: readonly number[]): string[] => {
				const size = dims.reduce((total, dim) => total * dim, 1);
				const isNested = values.some((value) => value.list) && dims.length > 1;
				const parts = isNested ? values.flatMap((value) => flat(value.list ?? [value], dims.slice(1))) : values.map((value) => this.cast(value, item));
				if (parts.length > size) throw new PackError("an array has more values than it has room for");
				while (parts.length < size) parts.push(zero(item));
				return parts;
			};
			return `${glslType(type)}[${count(type)}](${flat(items, type.dims).join(", ")})`;
		}
		const fields = [...this.structs].find(([id]) => spell(id) === type.base)?.[1];
		if (fields) return `${type.base}(${fields.map((field, index) => (items[index] ? this.cast(items[index], field.type) : zero(field.type))).join(", ")})`;
		if (isVector(type)) {
			const scalar: Type = { base: VECTORS[type.base].scalar };
			return `${type.base}(${Array.from({ length: VECTORS[type.base].size }, (_, index) => (items[index] ? this.cast(items[index], scalar) : zero(scalar))).join(", ")})`;
		}
		return items[0] ? this.cast(items[0], type) : zero(type);
	}

	// Expressions

	private expression(): Value {
		let value = this.assignment();
		while (this.accept(",")) {
			const next = this.assignment();
			value = { text: `(${value.text}, ${next.text})`, type: next.type };
		}
		return value;
	}
	private assignment(): Value {
		const left = this.ternary();
		const operator = this.peek();
		if (!ASSIGN.has(operator)) return left;
		this.at++;
		const right = this.peek() === "{" ? this.list() : this.assignment();
		if (operator === "=") return { text: `${left.text} = ${this.cast(right, left.type)}`, type: left.type };
		const joined = this.join(left.type, right.type);
		if (joined.base === left.type.base) {
			// GLSL takes `vec3 *= float` as it is.
			const plain = isVector(left.type) && right.type.base === "float";
			return { text: `${left.text} ${operator} ${plain ? right.text : this.cast(right, joined)}`, type: left.type };
		}
		const whole: Value = { text: `(${this.cast(left, joined)} ${operator.slice(0, -1)} ${this.cast(right, joined)})`, type: joined };
		return { text: `${left.text} = ${this.cast(whole, left.type)}`, type: left.type };
	}
	private ternary(): Value {
		const test = this.binary(0);
		if (!this.accept("?")) return test;
		const yes = this.assignment();
		this.expect(":");
		const no = this.assignment();
		const same = yes.type.base === no.type.base && !yes.type.dims && !no.type.dims;
		const type = same ? yes.type : this.join(yes.type, no.type);
		return {
			text: `(${this.cast(test, { base: "bool" })} ? ${this.cast(yes, type)} : ${this.cast(no, type)})`,
			type,
			constant: test.constant && yes.constant && no.constant,
		};
	}
	private binary(level: number): Value {
		if (level === PRECEDENCE.length) return this.unary();
		let left = this.binary(level + 1);
		while (PRECEDENCE[level].includes(this.peek())) {
			const operator = this.take();
			const right = this.binary(level + 1);
			const constant = left.constant && right.constant;
			if (operator === "&&" || operator === "||") {
				const flag: Type = { base: "bool" };
				left = { text: `(${this.cast(left, flag)} ${operator} ${this.cast(right, flag)})`, type: flag, constant };
				continue;
			}
			const joined = this.join(left.type, right.type);
			if (["==", "!=", "<", ">", "<=", ">="].includes(operator)) {
				if (isVector(joined)) throw new PackError(`it compares whole vectors (${operator})`);
				left = { text: `(${this.cast(left, joined)} ${operator} ${this.cast(right, joined)})`, type: { base: "bool" }, constant };
				continue;
			}
			if (["%", "&", "|", "^", "<<", ">>"].includes(operator) && (joined.base === "float" || joined.base.startsWith("vec"))) {
				throw new PackError(`it uses "${operator}" on fractions`);
			}
			const keep = (value: Value) => (isVector(joined) && value.type.base === VECTORS[joined.base].scalar ? value.text : this.cast(value, joined));
			left = { text: `(${keep(left)} ${operator} ${keep(right)})`, type: joined, constant };
		}
		return left;
	}
	private unary(): Value {
		const word = this.peek();
		if (word === "-" || word === "+") {
			this.at++;
			const value = this.unary();
			const type = value.type.base === "bool" ? { base: "int" } : value.type;
			return { text: `(${word}${this.cast(value, type)})`, type, constant: value.constant };
		}
		if (word === "!") {
			this.at++;
			const value = this.unary();
			return { text: `(!${this.cast(value, { base: "bool" })})`, type: { base: "bool" }, constant: value.constant };
		}
		if (word === "~") {
			this.at++;
			const value = this.unary();
			return { text: `(~${value.text})`, type: value.type };
		}
		if (word === "++" || word === "--") {
			this.at++;
			const value = this.unary();
			return { text: `(${word}${value.text})`, type: value.type };
		}
		if (word === "*") {
			// Only pointer arguments get here, and those are passed by reference.
			this.at++;
			const id = this.identifier();
			const found = this.find(id);
			if (!found?.pointer) throw new PackError(`it reads through a pointer (*${id})`);
			return { text: spell(id), type: found.type };
		}
		if (word === "&") throw new PackError(`it takes the address of something (&${this.peek(1)}) outside a function call`);
		if (word === "(" && this.isType(1)) {
			this.at++;
			const type = this.type();
			if (this.peek() === "*") throw new PackError("it casts to a pointer");
			this.expect(")");
			const value = this.peek() === "{" ? this.list() : this.unary();
			return { text: this.cast(value, type), type, constant: value.constant };
		}
		return this.postfix();
	}
	private list(): Value {
		this.expect("{");
		const items: Value[] = [];
		while (!this.accept("}")) {
			items.push(this.peek() === "{" ? this.list() : this.assignment());
			if (!this.accept(",") && this.peek() !== "}") this.expect("}");
		}
		const constant = items.every((item) => item.constant);
		return { text: "", type: { base: "list" }, list: items, constant };
	}
	private primary(): Value {
		const token = this.tokens[this.at];
		if (!token) throw new PackError("the file ends in the middle of an expression");
		if (token.kind === "num") {
			this.at++;
			const isHex = /^0x/i.test(token.text);
			const isFloat = !isHex && /[.eEfF]/.test(token.text);
			const isUnsigned = /u$/i.test(token.text);
			const plain = isHex ? token.text : token.text.replace(/[fFuUlL]+$/, "");
			if (!isFloat) return { text: isUnsigned && !isHex ? `${plain}u` : plain, type: { base: isUnsigned ? "uint" : "int" }, constant: true };
			return { text: /[.eE]/.test(plain) ? plain.replace(/^\./, "0.").replace(/\.$/, ".0").replace(/\.([eE])/, ".0$1") : `${plain}.0`, type: { base: "float" }, constant: true };
		}
		if (this.accept("(")) {
			const value = this.expression();
			this.expect(")");
			return { ...value, text: /^\(.*\)$/.test(value.text) && !value.text.slice(1, -1).includes(")") ? value.text : `(${value.text})` };
		}
		const id = this.identifier();
		if (id === "true" || id === "false") return { text: id, type: { base: "bool" }, constant: true };
		if (this.peek() === "(") return this.call(id);
		const found = this.find(id);
		if (found) {
			if (found.pointer && this.peek() !== "->") throw new PackError(`it uses the pointer "${id}" as a value`);
			return { text: spell(id), type: found.type, constant: found.constant };
		}
		if (id in CONSTANTS) return { text: CONSTANTS[id], type: { base: "float" }, constant: true };
		if (id === "TIMELINE_FRAME_INDEX") return { text: "pk_frame", type: { base: "int" } };
		if (id === "TRANSITION_PROGRESS") return { text: "progress", type: { base: "float" } };
		throw new PackError(`it uses "${id}", which isn't defined in the file`);
	}
	private postfix(): Value {
		let value = this.primary();
		for (;;) {
			// Pointers are references here, so both arrows and dots read a field.
			if (this.accept(".") || this.accept("->")) {
				const field = this.identifier();
				if (isVector(value.type)) {
					const { size, scalar } = VECTORS[value.type.base];
					if (!/^[xyzw]{1,4}$/.test(field) || [...field].some((axis) => "xyzw".indexOf(axis) >= size)) throw new PackError(`a ${this.show(value.type)} has no ".${field}"`);
					value = { text: `${value.text}.${field}`, type: { base: field.length === 1 ? scalar : `${scalar === "int" ? "i" : ""}vec${field.length}` }, constant: value.constant };
				} else {
					const fields = [...this.structs].find(([id]) => spell(id) === value.type.base)?.[1];
					const match = fields?.find((item) => item.name === field);
					if (!match) throw new PackError(`it reads ".${field}" from something that doesn't have it`);
					value = { text: `${value.text}.${spell(field)}`, type: match.type };
				}
			} else if (this.accept("[")) {
				const index = this.expression();
				this.expect("]");
				const dims = value.partial?.left ?? value.type.dims;
				if (!dims) throw new PackError("it reads a single value like an array");
				const base = value.partial?.name ?? value.text;
				const at = this.cast(index, { base: "int" });
				const offset = value.partial ? `(${value.partial.index} * ${dims[0]} + ${at})` : at;
				const left = dims.slice(1);
				value =
					left.length > 0
						? { text: base, type: { base: value.type.base, dims: left }, partial: { name: base, index: offset, left } }
						: { text: `${base}[${offset}]`, type: { base: value.type.base } };
			} else if (this.peek() === "++" || this.peek() === "--") {
				value = { text: `(${value.text}${this.take()})`, type: value.type };
			} else {
				if (value.partial) throw new PackError("it uses part of a table as a value");
				return value;
			}
		}
	}
	private arguments(info?: FunctionInfo): Value[] {
		this.expect("(");
		const args: Value[] = [];
		while (!this.accept(")")) {
			const wantsPointer = info?.params[args.length]?.pointer;
			if (wantsPointer) {
				if (this.accept("&")) args.push(this.postfix());
				else {
					const id = this.identifier();
					const found = this.find(id);
					if (!found?.pointer) throw new PackError(`it passes "${id}" as a pointer`);
					args.push({ text: spell(id), type: found.type });
				}
			} else args.push(this.assignment());
			if (!this.accept(",") && this.peek() !== ")") this.expect(")");
		}
		return args;
	}
	private call(id: string): Value {
		const own = this.functions.get(id);
		if (own) {
			const args = this.arguments(own);
			if (args.length !== own.params.length) throw new PackError(`it calls ${id} with ${args.length} values instead of ${own.params.length}`);
			const parts = args.map((arg, index) => {
				const { type, pointer } = own.params[index];
				if (pointer && arg.type.base !== type.base) throw new PackError(`it passes the wrong type to ${id}`);
				return pointer ? arg.text : this.cast(arg, type);
			});
			return { text: `${spell(id)}(${parts.join(", ")})`, type: own.returns };
		}
		if (id === "_tex2D" || id === "_tex2DVec4") {
			const args = this.arguments();
			if (id === "_tex2DVec4" || args[0]?.type.base !== "texture") throw new PackError(`it uses ${id} in a way that has no equivalent here`);
			const at = args.slice(1, 3).map((arg) => this.cast(arg, { base: "float" }));
			return { text: `pk_tex(${args[0].text}, vec2(${at.join(", ")}))`, type: { base: "float" } };
		}
		const vector = VECTOR_MAKERS[id];
		if (vector) {
			const args = this.arguments();
			const { size, scalar } = VECTORS[vector];
			const given = args.reduce((total, arg) => total + (VECTORS[arg.type.base]?.size ?? 1), 0);
			if (given !== size && args.length !== 1) throw new PackError(`${id} is given ${given} numbers`);
			const parts = args.map((arg) => (isScalar(arg.type) ? this.cast(arg, { base: scalar }) : arg.text));
			return { text: `${vector}(${parts.join(", ")})`, type: { base: vector }, constant: args.every((arg) => arg.constant) };
		}
		const builtin = Object.hasOwn(BUILTINS, id) ? BUILTINS[id] : undefined;
		if (builtin) {
			const args = this.arguments();
			if (args.length !== builtin.args) throw new PackError(`${id} is given ${args.length} values instead of ${builtin.args}`);
			let type = args.map((arg) => arg.type).reduce((a, b) => this.join(a, b));
			const isWhole = type.base === "int" || type.base === "uint" || type.base === "bool" || type.base.startsWith("ivec");
			if (isWhole && !builtin.ints) type = { base: isVector(type) ? type.base.slice(1) : "float" };
			if (type.base === "bool" || type.base === "uint") type = { base: "int" };
			const parts = args.map((arg) => this.cast(arg, type));
			const text = builtin.glsl.includes("$")
				? builtin.glsl.replace(/\$(\d)/g, (_, index) => `(${parts[Number(index)]})`)
				: `${builtin.glsl}(${parts.join(", ")})`;
			const returns = builtin.returns === "same" ? type : { base: builtin.returns };
			return { text, type: returns, constant: !builtin.glsl.startsWith("pk_") && args.every((arg) => arg.constant) };
		}
		if (/^(APPLY|DEFINE)_/.test(id)) throw new PackError(`it uses ${id}, which only DaVinci Resolve has`);
		throw new PackError(`it calls ${id}, which has no equivalent here`);
	}

	// Statements

	private declaration(isGlobal: boolean): string {
		const type = this.type();
		const parts: string[] = [];
		do {
			if (this.peek() === "*") throw new PackError(`it declares a pointer (${this.show(type)} *${this.peek(1)})`);
			const id = this.identifier();
			let full = this.dimensions(type);
			const value = this.accept("=") ? (this.peek() === "{" ? this.list() : this.assignment()) : null;
			if (full.dims?.[0] === 0) {
				if (!value?.list) throw new PackError(`the array "${id}" has no size`);
				const rest = full.dims.slice(1).reduce((total, size) => total * size, 1);
				const isNested = value.list.some((item) => item.list);
				full = { ...full, dims: [isNested ? value.list.length : Math.ceil(value.list.length / rest), ...full.dims.slice(1)] };
			}
			const constant = isGlobal && Boolean(value?.constant);
			this.scopes.at(-1)?.set(id, { type: full, constant });
			const head = `${glslType(full)}${full.dims ? `[${count(full)}]` : ""} ${spell(id)}`;
			const initial = value ? this.cast(value, full) : null;
			if (isGlobal && initial !== null && !constant) {
				this.later.push(`${spell(id)} = ${initial};`);
				parts.push(`${head};`);
			} else {
				parts.push(`${constant ? "const " : ""}${head}${initial === null ? "" : ` = ${initial}`};`);
			}
		} while (this.accept(","));
		this.expect(";");
		return parts.join(" ");
	}
	private block(): string {
		this.expect("{");
		this.scopes.push(new Map());
		const parts: string[] = [];
		while (!this.accept("}")) parts.push(this.statement());
		this.scopes.pop();
		return `{\n${parts.join("\n")}\n}`;
	}
	private loop(turns: number | null, body: () => string): string {
		if (turns === null) this.hasOpenLoop = true;
		else this.fixedTurns *= Math.max(1, turns);
		return `{\nPK_GUARD\n${body()}\n}`;
	}
	private statement(): string {
		const word = this.peek();
		if (word === "{") return this.block();
		if (this.accept(";")) return ";";
		if (word === "goto" || word === "asm") throw new PackError(`it uses ${word}`);
		if (this.isType() && this.peek(1) !== "(") return this.declaration(false);
		if (this.accept("if")) {
			this.expect("(");
			const test = this.cast(this.expression(), { base: "bool" });
			this.expect(")");
			const yes = this.statement();
			return `if (${test}) {\n${yes}\n}${this.accept("else") ? ` else {\n${this.statement()}\n}` : ""}`;
		}
		if (this.accept("for")) {
			this.expect("(");
			this.scopes.push(new Map());
			const from = this.at;
			let first = ";";
			if (this.isType()) first = this.declaration(false);
			else if (!this.accept(";")) {
				first = `${this.expression().text};`;
				this.expect(";");
			}
			const test = this.peek() === ";" ? "true" : this.cast(this.expression(), { base: "bool" });
			this.expect(";");
			const next = this.peek() === ")" ? "" : this.expression().text;
			const header = this.tokens.slice(from, this.at).map((token) => token.text).join(" ");
			this.expect(")");
			const body = this.loop(plainTurns(header), () => this.statement());
			this.scopes.pop();
			return `for (${first} ${test}; ${next}) ${body}`;
		}
		if (this.accept("while")) {
			this.expect("(");
			const test = this.cast(this.expression(), { base: "bool" });
			this.expect(")");
			return `while (${test}) ${this.loop(null, () => this.statement())}`;
		}
		if (this.accept("do")) {
			const body = this.loop(null, () => this.statement());
			this.expect("while");
			this.expect("(");
			const test = this.cast(this.expression(), { base: "bool" });
			this.expect(")");
			this.expect(";");
			return `do ${body} while (${test});`;
		}
		if (this.accept("switch")) {
			this.expect("(");
			const value = this.cast(this.expression(), { base: "int" });
			this.expect(")");
			this.expect("{");
			this.scopes.push(new Map());
			const parts: string[] = [];
			while (!this.accept("}")) {
				if (this.accept("case")) {
					parts.push(`case ${this.ternary().text}:`);
					this.expect(":");
				} else if (this.accept("default")) {
					this.expect(":");
					parts.push("default:");
				} else parts.push(this.statement());
			}
			this.scopes.pop();
			return `switch (${value}) {\n${parts.join("\n")}\n}`;
		}
		if (this.accept("return")) {
			if (this.accept(";")) return "return;";
			const value = this.peek() === "{" ? this.list() : this.expression();
			this.expect(";");
			return `return ${this.cast(value, this.returns)};`;
		}
		if (word === "break" || word === "continue") {
			this.at++;
			this.expect(";");
			return `${word};`;
		}
		const value = this.expression();
		this.expect(";");
		return `${value.text};`;
	}

	// The file

	private struct(isTypedef: boolean): string {
		const tag = this.peek() === "{" ? null : this.identifier();
		this.expect("{");
		const fields: Array<{ name: string; type: Type }> = [];
		while (!this.accept("}")) {
			const type = this.type();
			do {
				if (this.peek() === "*") throw new PackError("it keeps a pointer in a struct");
				const id = this.identifier();
				fields.push({ name: id, type: this.dimensions(type) });
			} while (this.accept(","));
			this.expect(";");
		}
		const alias = isTypedef ? this.identifier() : null;
		this.expect(";");
		const id = alias ?? tag;
		if (!id) throw new PackError("it has a struct without a name");
		this.structs.set(id, fields);
		if (tag && alias) this.structs.set(tag, fields);
		if (tag && alias && tag !== alias) this.aliases.set(tag, { base: spell(id) });
		return `struct ${spell(id)} {\n${fields.map((field) => `${glslType(field.type)} ${spell(field.name)}${field.type.dims ? `[${count(field.type)}]` : ""};`).join("\n")}\n};`;
	}
	private functionOrGlobal(): string {
		const start = this.at;
		const returns = this.type();
		if (this.peek() === "*") throw new PackError("one of its functions returns a pointer");
		const id = this.identifier();
		if (this.peek() !== "(") {
			this.at = start;
			return this.declaration(true);
		}
		this.expect("(");
		const scope = new Map<string, { type: Type; pointer?: boolean }>();
		const params: FunctionInfo["params"] = [];
		const heads: string[] = [];
		if (this.peek() === "void" && this.peek(1) === ")") this.at++;
		while (!this.accept(")")) {
			const base = this.type();
			const pointer = this.accept("*") || this.accept("&");
			while (QUALIFIERS.has(this.peek())) this.at++;
			const argument = this.tokens[this.at]?.kind === "id" ? this.identifier() : `unnamed${params.length}`;
			const type = this.dimensions(base);
			if (type.dims?.includes(0) || (pointer && base.base === "texture")) throw new PackError(`it passes an array of unknown size to ${id}`);
			params.push({ type, pointer });
			scope.set(argument, { type, pointer });
			heads.push(`${pointer ? "inout " : ""}${glslType(type)}${type.dims ? `[${count(type)}]` : ""} ${spell(argument)}`);
			if (!this.accept(",") && this.peek() !== ")") this.expect(")");
		}
		const info: FunctionInfo = { returns, params };
		const head = `${glslType(returns)} ${spell(id)}(${heads.join(", ")})`;
		if (this.functions.has(id) && this.peek() === "{" && this.entry?.name === id) throw new PackError(`it defines ${id} twice`);
		this.functions.set(id, info);
		if (this.accept(";")) return `${head};`;
		if (id === "transform" || id === "transition") this.entry = { name: id, info };
		this.returns = returns;
		this.scopes.push(scope);
		const body = this.block();
		this.scopes.pop();
		return `${head} ${body}`;
	}

	run(): DctlProgram {
		const parts: string[] = [];
		while (this.at < this.tokens.length) {
			if (this.accept(";")) continue;
			const word = this.peek();
			if (word === "typedef") {
				this.at++;
				if (this.accept("struct")) parts.push(this.struct(true));
				else {
					const type = this.type();
					const id = this.identifier();
					this.aliases.set(id, this.dimensions(type));
					this.expect(";");
				}
			} else if (word === "struct" && (this.peek(1) === "{" || this.peek(2) === "{")) {
				this.at++;
				parts.push(this.struct(false));
			} else if (word === "enum") {
				this.at++;
				if (this.peek() !== "{") this.aliases.set(this.identifier(), { base: "int" });
				this.expect("{");
				let value = 0;
				while (!this.accept("}")) {
					const id = this.identifier();
					if (this.accept("=")) value = this.constantInt();
					this.scopes[0].set(id, { type: { base: "int" }, constant: true });
					parts.push(`const int ${spell(id)} = ${value++};`);
					if (!this.accept(",") && this.peek() !== "}") this.expect("}");
				}
				this.expect(";");
			} else if (word === "__KERNEL__") {
				throw new PackError("it is a whole-frame kernel, not a per-pixel DCTL");
			} else if (this.isType()) {
				parts.push(this.functionOrGlobal());
			} else if (/^(DEFINE|APPLY)_/.test(word)) {
				throw new PackError(`it uses ${word}, which only DaVinci Resolve has`);
			} else {
				throw new PackError(`"${word}" isn't something this app understands at the top level`);
			}
		}
		if (!this.entry) throw new PackError("it has no transform() function, so it isn't a per-pixel DCTL");
		const { info } = this.entry;
		const args = info.params.map(({ type }) => type.base);
		const textures = args.filter((arg) => arg === "texture").length;
		const entry = this.entry.name === "transition" ? "transition" : textures > 0 ? "texture" : "pixel";
		const isKnown =
			args.slice(0, 4).every((arg) => arg === "int") &&
			(entry === "pixel" ? args.length === 7 || args.length === 8 : entry === "texture" ? args.length === 7 || args.length === 8 : args.length === 12) &&
			args.slice(4).every((arg) => arg === (entry === "pixel" ? "float" : "texture")) &&
			(info.returns.base === "vec3" || info.returns.base === "vec4");
		if (!isKnown) throw new PackError(`its ${this.entry.name}() function takes values this app can't supply`);

		const needsGuard = !this.trusted && (this.hasOpenLoop || this.fixedTurns > MAX_LOOP_TURNS);
		const glsl = `${parts.join("\n")}\nvoid pk_init() { ${this.later.join(" ")} }`.replace(
			/PK_GUARD\n/g,
			needsGuard ? `if (++pk_turns > ${MAX_LOOP_TURNS}) break;\n` : "",
		);
		return { glsl, entry, args, returns: info.returns.base };
	}
}

/** Turns of `int i = 0 ; i < 9 ; i ++`, or null. */
function plainTurns(header: string): number | null {
	const match = /^int (\w+) = (\d+) ; \1 (<=?) (\d+) ; (?:\1 \+\+|\+\+ \1)$/.exec(header);
	return match ? Math.max(0, Number(match[4]) - Number(match[2]) + (match[3] === "<=" ? 1 : 0)) : null;
}

export function transpileDctl({
	source,
	settings,
	enumerators,
	trusted = false,
}: {
	source: string;
	settings: readonly DctlSetting[];
	/** Names of combo box choices, usable as numbers in the code. */
	enumerators: ReadonlyMap<string, number>;
	trusted?: boolean;
}): DctlProgram {
	const program = new Transpiler(preprocess(source), settings, enumerators, trusted).run();
	const constants = [...enumerators].map(([id, value]) => `const int ${spell(id)} = ${value};`);
	return { ...program, glsl: [...constants, program.glsl].join("\n") };
}

export const dctlName = spell;
