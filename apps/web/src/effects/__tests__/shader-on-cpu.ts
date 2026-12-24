// Runs an effect's real shader text without a graphics card, for tests. It
// understands the part of GLSL ES 3.00 our effects use and, like a real
// compiler, refuses to mix whole numbers and fractions.

import { effectsRegistry } from "@/effects/registry";
import type { ParamValues } from "@/params";
import { buildDefaultParamValues } from "@/params/registry";
import { fragmentSource, MAX_PARAMS } from "@/services/renderer/fx/shader-source";

/** Straight colours, four numbers a pixel, top row first. */
export interface Picture {
	width: number;
	height: number;
	data: Float32Array;
}

type Value = number | boolean | number[] | Sampler;
interface Sampler {
	size: number[];
	read(at: number[]): number[];
}
interface Token {
	kind: "number" | "word" | "sign" | "end";
	text: string;
}
interface Code {
	type: string;
	js: string;
}
interface FunctionInfo {
	name: string;
	returns: string;
	params: string[];
}

const WIDTH: Record<string, number> = { float: 1, int: 1, bool: 1, vec2: 2, vec3: 3, vec4: 4, ivec2: 2, ivec3: 3, ivec4: 4 };
const TYPES = new Set([...Object.keys(WIDTH), "void", "sampler2D", "sampler3D"]);
const vec = (size: number) => (size === 1 ? "float" : `vec${size}`);
const baseOf = (type: string) => (type === "bool" ? "bool" : type.startsWith("i") ? "int" : "float");
const SWIZZLES = ["xyzw", "rgba", "stpq"];

const map1 = (f: (x: number) => number) => (a: Value) => (Array.isArray(a) ? a.map(f) : f(a as number));
const mapN = (f: (...x: number[]) => number) => (...values: Value[]) => {
	const wide = values.find(Array.isArray) as number[] | undefined;
	const at = (value: Value, i: number) => (Array.isArray(value) ? value[i] : (value as number));
	return wide ? wide.map((_, i) => f(...values.map((value) => at(value, i)))) : f(...(values as number[]));
};
const dot = (a: Value, b: Value) => (Array.isArray(a) ? a.reduce((sum, x, i) => sum + x * (b as number[])[i], 0) : (a as number) * (b as number));
const step = (edge: number, x: number) => (x < edge ? 0 : 1);
const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

const SAME = ["abs", "sign", "floor", "ceil", "fract", "sqrt", "inversesqrt", "exp", "exp2", "log", "log2", "sin", "cos", "tan", "atan", "asin", "acos", "radians", "degrees"];
const RUNTIME = {
	add: mapN((a, b) => a + b),
	sub: mapN((a, b) => a - b),
	mul: mapN((a, b) => a * b),
	div: mapN((a, b) => a / b),
	idiv: mapN((a, b) => Math.trunc(a / b)),
	neg: map1((x) => -x),
	abs: map1(Math.abs), sign: map1(Math.sign), floor: map1(Math.floor), ceil: map1(Math.ceil), fract: map1((x) => x - Math.floor(x)),
	sqrt: map1(Math.sqrt), inversesqrt: map1((x) => 1 / Math.sqrt(x)), exp: map1(Math.exp), exp2: map1((x) => 2 ** x), log: map1(Math.log), log2: map1(Math.log2),
	sin: map1(Math.sin), cos: map1(Math.cos), tan: map1(Math.tan), asin: map1(Math.asin), acos: map1(Math.acos),
	radians: map1((x) => (x * Math.PI) / 180), degrees: map1((x) => (x * 180) / Math.PI),
	atan: (a: Value, b?: Value) => (b === undefined ? map1(Math.atan)(a) : mapN(Math.atan2)(a, b)),
	pow: mapN((a, b) => a ** b), mod: mapN((a, b) => a - b * Math.floor(a / b)), min: mapN(Math.min), max: mapN(Math.max),
	clamp: mapN((x, a, b) => Math.min(b, Math.max(a, x))), mix: mapN((a, b, t) => a * (1 - t) + b * t), step: mapN(step), smoothstep: mapN(smooth),
	dot, length: (a: Value) => Math.sqrt(dot(a, a)), distance: (a: Value, b: Value) => RUNTIME.length(RUNTIME.sub(a, b)),
	normalize: (a: Value) => RUNTIME.div(a, RUNTIME.length(a)),
	texture: (sampler: Sampler, at: number[]) => sampler.read(at),
	textureSize: (sampler: Sampler) => sampler.size,
	make: (size: number, values: Value[]) => {
		const flat = values.flatMap((value) => (Array.isArray(value) ? value : [Number(value)]));
		return flat.length === 1 ? new Array<number>(size).fill(flat[0]) : flat.slice(0, size);
	},
	pick: (value: number[], at: number[]) => (at.length === 1 ? value[at[0]] : at.map((i) => value[i])),
	put: (value: number[], at: number[], part: Value) => {
		const next = [...value];
		for (const [i, index] of at.entries()) next[index] = Array.isArray(part) ? part[i] : (part as number);
		return next;
	},
};

/** What a built-in function gives back, or null when these arguments don't fit it. */
function builtinType(name: string, args: string[]): string | null {
	const [a, b, c] = args;
	const isFloat = args.every((type) => baseOf(type) === "float" && type in WIDTH);
	if (name === "texture") return "vec4";
	if (name === "textureSize") return args[1] === "int" ? (a === "sampler3D" ? "ivec3" : "ivec2") : null;
	if ((name === "abs" || name === "sign") && args.length === 1 && a !== "bool") return a;
	if (["min", "max", "clamp"].includes(name) && args.length === (name === "clamp" ? 3 : 2)) {
		return args.every((type) => baseOf(type) === baseOf(a)) && b === (c ?? b) && (b === a || WIDTH[b] === 1) ? a : null;
	}
	if (!isFloat) return null;
	if (SAME.includes(name)) return args.length === 1 || (name === "atan" && a === b) ? a : null;
	if (name === "pow") return a === b && args.length === 2 ? a : null;
	if (name === "mod") return b === a || b === "float" ? a : null;
	if (name === "mix") return a === b && (c === a || c === "float") ? a : null;
	if (name === "step") return a === b || a === "float" ? b : null;
	if (name === "smoothstep") return a === b && (a === c || a === "float") ? c : null;
	if (name === "dot" || name === "distance") return a === b ? "float" : null;
	if (name === "length") return "float";
	return name === "normalize" ? a : null;
}

function tokenize(source: string): Token[] {
	const defines = new Map<string, string>();
	const lines = source
		.replace(/\/\*[\s\S]*?\*\//g, " ")
		.replace(/\/\/.*/g, "")
		.split("\n")
		.filter((line) => {
			const found = /^\s*#define\s+(\w+)\s+(.*)$/.exec(line);
			if (found) defines.set(found[1], found[2]);
			return !/^\s*#/.test(line);
		});
	const split = (text: string): Token[] =>
		(text.match(/\d+\.\d*(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?|\d+(?:[eE][-+]?\d+)?|\w+|<<|>>|[-+*/<>=!]=|&&|\|\||\+\+|--|[^\s\w]/g) ?? []).flatMap((part) => {
			const replaced = defines.get(part);
			if (replaced !== undefined) return split(replaced);
			return [{ kind: /^[.\d]/.test(part) && part !== "." ? ("number" as const) : /^\w/.test(part) ? ("word" as const) : ("sign" as const), text: part }];
		});
	return [...split(lines.join("\n")), { kind: "end", text: "" }];
}

class Translator {
	private at = 0;
	private scopes: Array<Map<string, string>> = [new Map()];
	private functions: FunctionInfo[] = [];
	private returns = "void";

	constructor(private tokens: Token[]) {}

	private get now() { return this.tokens[this.at]; }
	private is(text: string) { return this.now.kind !== "end" && this.now.text === text; }
	private take(text?: string): string {
		if (text !== undefined && !this.is(text)) this.fail(`expected "${text}"`);
		return this.tokens[this.at++].text;
	}
	private skip(text: string): boolean {
		if (!this.is(text)) return false;
		this.at++;
		return true;
	}
	private fail(message: string): never {
		throw new Error(`${message} near "${this.tokens.slice(Math.max(0, this.at - 6), this.at + 4).map(({ text }) => text).join(" ")}"`);
	}
	private typeOf(name: string): string {
		for (const scope of this.scopes.toReversed()) {
			const found = scope.get(name);
			if (found) return found;
		}
		return this.fail(`unknown name ${name}`);
	}
	private inScope<T>(work: () => T): T {
		this.scopes.push(new Map());
		const result = work();
		this.scopes.pop();
		return result;
	}

	program(): string {
		const out: string[] = [];
		while (this.now.kind !== "end") {
			if (this.is("precision")) {
				while (!this.skip(";")) this.at++;
			} else if (["uniform", "in", "out"].includes(this.now.text)) {
				this.at++;
				const type = this.take();
				const name = this.take();
				if (this.skip("[")) {
					while (!this.skip("]")) this.at++;
					this.scopes[0].set(name, `${type}[]`);
				} else this.scopes[0].set(name, type);
				this.take(";");
			} else out.push(this.global());
		}
		return out.join("\n");
	}

	private global(): string {
		if (this.is("const")) return this.statement();
		const returns = this.take();
		if (!TYPES.has(returns)) this.fail(`unknown type ${returns}`);
		const name = this.take();
		return this.inScope(() => {
			const params: string[] = [];
			const names: string[] = [];
			this.take("(");
			while (!this.skip(")")) {
				params.push(this.take());
				names.push(this.take());
				this.scopes.at(-1)?.set(names[names.length - 1], params[params.length - 1]);
				this.skip(",");
			}
			this.functions.push({ name, returns, params });
			this.returns = returns;
			return `function ${this.jsName(name, params)}(${names.map((item) => `$${item}`).join(",")}) ${this.block()}`;
		});
	}

	private jsName = (name: string, params: string[]) => `${name}_${params.join("_")}`;

	private block(): string {
		return this.inScope(() => {
			this.take("{");
			const out: string[] = [];
			while (!this.skip("}")) out.push(this.statement());
			return `{${out.join("\n")}}`;
		});
	}

	private statement(): string {
		if (this.is("{")) return this.block();
		if (this.skip(";")) return ";";
		if (this.skip("if")) {
			this.take("(");
			const test = this.expect("bool");
			this.take(")");
			const then = this.statement();
			return `if (${test}) {${then}}${this.skip("else") ? ` else {${this.statement()}}` : ""}`;
		}
		if (this.skip("for")) {
			return this.inScope(() => {
				this.take("(");
				const first = this.statement();
				const test = this.expect("bool");
				this.take(";");
				const next = this.assignment();
				this.take(")");
				return `for (${first} ${test}; ${next}) {${this.statement()}}`;
			});
		}
		if (this.skip("return")) {
			const value = this.is(";") ? "" : this.expect(this.returns);
			this.take(";");
			return `return ${value};`;
		}
		if (this.is("break") || this.is("continue")) {
			const word = this.take();
			this.take(";");
			return `${word};`;
		}
		this.skip("const");
		if (TYPES.has(this.now.text) && this.tokens[this.at + 1].kind === "word") {
			const type = this.take();
			const parts: string[] = [];
			do {
				const name = this.take();
				const value = this.skip("=") ? this.expect(type) : "undefined";
				this.scopes.at(-1)?.set(name, type);
				parts.push(`$${name} = ${value}`);
			} while (this.skip(","));
			this.take(";");
			return `let ${parts.join(", ")};`;
		}
		const code = this.assignment();
		this.take(";");
		return `${code};`;
	}

	private expect(type: string): string {
		const code = this.ternary();
		if (code.type !== type) this.fail(`expected ${type} but got ${code.type}`);
		return code.js;
	}

	private assignment(): string {
		const start = this.at;
		if (this.skip("++") || this.skip("--")) return `${this.tokens[start].text}$${this.take()}`;
		if (this.now.kind === "word") {
			const name = this.take();
			const target = `$${name}`;
			if (this.is("++") || this.is("--")) return `${target}${this.take()}`;
			const type = this.scopes.some((scope) => scope.has(name)) ? this.typeOf(name) : "";
			let part: number[] | null = null;
			if (type && this.skip(".")) part = this.swizzle(this.take());
			const sign = this.now.text;
			if (type && ["=", "+=", "-=", "*=", "/="].includes(sign)) {
				this.at++;
				const wanted = part ? (baseOf(type) === "int" ? "int" : vec(part.length)) : type;
				const old: Code = part ? { type: wanted, js: `R.pick(${target},[${part}])` } : { type, js: target };
				const right = this.ternary();
				const value = sign === "=" ? right : this.arithmetic(sign[0], old, right);
				if (value.type !== wanted) this.fail(`can't put ${value.type} into ${wanted}`);
				return part ? `${target} = R.put(${target},[${part}],${value.js})` : `${target} = ${value.js}`;
			}
			this.at = start;
		}
		return this.ternary().js;
	}

	private swizzle(text: string): number[] {
		const set = SWIZZLES.find((letters) => [...text].every((letter) => letters.includes(letter)));
		if (!set) this.fail(`bad swizzle ${text}`);
		return [...text].map((letter) => (set as string).indexOf(letter));
	}

	private ternary(): Code {
		const test = this.binary(0);
		if (!this.skip("?")) return test;
		if (test.type !== "bool") this.fail("a choice needs a bool");
		const yes = this.ternary();
		this.take(":");
		const no = this.ternary();
		if (yes.type !== no.type) this.fail(`a choice between ${yes.type} and ${no.type}`);
		return { type: yes.type, js: `(${test.js} ? ${yes.js} : ${no.js})` };
	}

	private static LEVELS = [["||"], ["&&"], ["&"], ["==", "!="], ["<", ">", "<=", ">="], ["<<", ">>"], ["+", "-"], ["*", "/", "%"]];

	private binary(level: number): Code {
		if (level === Translator.LEVELS.length) return this.unary();
		let left = this.binary(level + 1);
		while (this.now.kind === "sign" && Translator.LEVELS[level].includes(this.now.text)) {
			const sign = this.take();
			const right = this.binary(level + 1);
			if (["+", "-", "*", "/", "%"].includes(sign)) left = this.arithmetic(sign, left, right);
			else {
				if (left.type !== right.type) this.fail(`${left.type} ${sign} ${right.type}`);
				const isWhole = ["&", "<<", ">>"].includes(sign);
				if (isWhole && left.type !== "int") this.fail(`${sign} needs whole numbers`);
				if (["||", "&&"].includes(sign) && left.type !== "bool") this.fail(`${sign} needs bools`);
				left = { type: isWhole ? "int" : "bool", js: `(${left.js} ${sign} ${right.js})` };
			}
		}
		return left;
	}

	private arithmetic(sign: string, left: Code, right: Code): Code {
		const [a, b] = [left.type, right.type];
		if (!(a in WIDTH) || !(b in WIDTH) || a === "bool" || b === "bool" || baseOf(a) !== baseOf(b) || (WIDTH[a] > 1 && WIDTH[b] > 1 && a !== b)) this.fail(`${a} ${sign} ${b}`);
		const type = WIDTH[a] >= WIDTH[b] ? a : b;
		const isWhole = baseOf(type) === "int";
		if (WIDTH[type] === 1) return { type, js: isWhole && sign === "/" ? `Math.trunc(${left.js} / ${right.js})` : `(${left.js} ${sign} ${right.js})` };
		const name = { "+": "add", "-": "sub", "*": "mul", "/": isWhole ? "idiv" : "div" }[sign];
		return { type, js: `R.${name}(${left.js},${right.js})` };
	}

	private unary(): Code {
		if (this.skip("-")) {
			const code = this.unary();
			return { type: code.type, js: WIDTH[code.type] === 1 ? `(-${code.js})` : `R.neg(${code.js})` };
		}
		if (this.skip("+")) return this.unary();
		if (this.skip("!")) return { type: "bool", js: `(!${this.unary().js})` };
		let code = this.primary();
		while (this.is(".") || this.is("[")) {
			if (this.skip("[")) {
				const index = this.expect("int");
				this.take("]");
				code = { type: code.type.endsWith("[]") ? code.type.slice(0, -2) : baseOf(code.type), js: `${code.js}[${index}]` };
				continue;
			}
			this.take(".");
			const part = this.swizzle(this.take());
			if (Math.max(...part) >= WIDTH[code.type] || WIDTH[code.type] === 1) this.fail(`${code.type} has no such part`);
			const base = baseOf(code.type);
			code = { type: base === "int" ? (part.length === 1 ? "int" : `ivec${part.length}`) : vec(part.length), js: `R.pick(${code.js},[${part}])` };
		}
		return code;
	}

	private primary(): Code {
		if (this.skip("(")) {
			const code = this.ternary();
			this.take(")");
			return code;
		}
		const token = this.now;
		this.at++;
		if (token.kind === "number") return { type: /[.eE]/.test(token.text) ? "float" : "int", js: String(Number(token.text)) };
		if (token.text === "true" || token.text === "false") return { type: "bool", js: token.text };
		if (!this.is("(")) return { type: this.typeOf(token.text), js: `$${token.text}` };
		this.take("(");
		const args: Code[] = [];
		while (!this.skip(")")) {
			args.push(this.ternary());
			this.skip(",");
		}
		const js = args.map((arg) => arg.js).join(",");
		const types = args.map(({ type }) => type);
		if (token.text in WIDTH) {
			const size = WIDTH[token.text];
			const given = types.reduce((sum, type) => sum + WIDTH[type], 0);
			if (size > 1 && given !== 1 && given < size) this.fail(`${token.text} needs more numbers`);
			if (size === 1) return { type: token.text, js: token.text === "int" ? `Math.trunc(${js})` : `Number(${js})` };
			return { type: token.text, js: `R.make(${size},[${js}])` };
		}
		const own = this.functions.find(({ name, params }) => name === token.text && params.join() === types.join());
		if (own) return { type: own.returns, js: `${this.jsName(own.name, own.params)}(${js})` };
		const type = builtinType(token.text, types);
		if (!type) return this.fail(`no function ${token.text}(${types.join(", ")})`);
		return { type, js: `R.${token.text}(${js})` };
	}
}

const UNIFORMS = ["u_image", "u_original", "u_curve", "u_lut", "u_resolution", "u_time", "u_p", "u_pass", "u_final"];

/** Throws with the place of the mistake when the shader wouldn't compile. */
export function compileShader(source: string): (uniforms: Record<string, Value | number[][]>) => (uv: number[]) => number[] {
	const js = new Translator(tokenize(source)).program();
	const make = new Function("R", "uniforms", `${UNIFORMS.map((name) => `let $${name} = uniforms.${name};`).join("\n")}\nlet $v_uv, $outColor;\n${js}\nreturn (uv) => { $v_uv = uv; main_(); return $outColor; };`);
	return (uniforms) => make(RUNTIME, uniforms) as (uv: number[]) => number[];
}

/** A picture (premultiplied) as a sampler: smooth between pixels, first row at the top (v = 1). */
function pictureSampler({ width, height, data }: Picture): Sampler {
	const clampTo = (value: number, most: number) => Math.min(most, Math.max(0, value));
	return {
		size: [width, height],
		read: ([u, v]) => {
			const [x, y] = [u * width - 0.5, (1 - v) * height - 0.5];
			const [x0, y0] = [Math.floor(x), Math.floor(y)];
			const [tx, ty] = [x - x0, y - y0];
			const out = [0, 0, 0, 0];
			for (const [dx, dy, share] of [[0, 0, (1 - tx) * (1 - ty)], [1, 0, tx * (1 - ty)], [0, 1, (1 - tx) * ty], [1, 1, tx * ty]]) {
				if (share === 0) continue;
				const at = (clampTo(y0 + dy, height - 1) * width + clampTo(x0 + dx, width - 1)) * 4;
				for (let i = 0; i < 4; i++) out[i] += data[at + i] * share;
			}
			return out;
		},
	};
}

/** Samples a cube (or, with one size, a curve) with smooth steps in between. */
function cubeSampler(data: Float32Array, size: number): Sampler {
	return {
		size: [size, size, size],
		read: (at) => {
			const f = at.map((value) => Math.min(size - 1, Math.max(0, value * size - 0.5)));
			const out = [0, 0, 0, 0];
			for (let corner = 0; corner < 8; corner++) {
				let share = 1;
				let index = 0;
				for (let axis = 2; axis >= 0; axis--) {
					const low = Math.floor(f[axis]);
					const isHigh = (corner >> axis) & 1;
					share *= isHigh ? f[axis] - low : 1 - f[axis] + low;
					index = index * size + Math.min(size - 1, low + isHigh);
				}
				if (share > 0) for (let i = 0; i < 4; i++) out[i] += data[index * 4 + i] * share;
			}
			return out;
		},
	};
}

const compiled = new Map<string, ReturnType<typeof compileShader>>();

/** What the graphics card would draw for this effect. */
export function runEffect({
	type,
	params,
	picture,
	time = 0,
	isCutout = false,
}: {
	type: string;
	params: ParamValues;
	picture: Picture;
	time?: number;
	/** The picture is a piece of a 1080-high one, so sizes in pixels are the real ones. */
	isCutout?: boolean;
}): Picture {
	const definition = effectsRegistry.get(type);
	const config = definition.renderer.gpu;
	if (!config) throw new Error(`${type} has no shader`);
	const source = fragmentSource(config.shader);
	const key = `${type} ${isCutout}`;
	const shader = compiled.get(key) ?? compileShader(isCutout ? source.replace("vec2(u_resolution.y / 1080.0)", "vec2(1.0)") : source);
	compiled.set(key, shader);
	const full = { ...buildDefaultParamValues(definition.params), ...params };
	const numbers = [...config.uniforms(full), ...new Array<number>(MAX_PARAMS).fill(0)].slice(0, MAX_PARAMS);
	const { width, height } = picture;
	const curve = config.curve?.(full);
	const lut = config.lut?.(full);
	const premultiplied = picture.data.slice();
	for (let i = 0; i < premultiplied.length; i += 4) for (let c = 0; c < 3; c++) premultiplied[i + c] *= premultiplied[i + 3];
	const original: Picture = { width, height, data: premultiplied };
	let input = original;
	const passes = Math.min(3, Math.max(1, config.passes ?? 1));
	for (let pass = 0; pass < passes; pass++) {
		const run = shader({
			u_image: pictureSampler(input),
			u_original: pictureSampler(original),
			u_curve: { size: [256, 1], read: ([u]) => { const at = Math.min(255, Math.max(0, u * 256 - 0.5)); const low = Math.floor(at); const high = Math.min(255, low + 1); const data = curve?.data; return [0, 1, 2, 3].map((i) => (data ? data[low * 4 + i] * (1 - at + low) + data[high * 4 + i] * (at - low) : at / 255)); } },
			u_lut: lut ? cubeSampler(lut.data, lut.size) : cubeSampler(new Float32Array(32), 2),
			u_resolution: [width, height],
			u_time: time,
			u_p: Array.from({ length: MAX_PARAMS / 4 }, (_, i) => numbers.slice(i * 4, i * 4 + 4)),
			u_pass: pass,
			u_final: pass === passes - 1 ? 1 : 0,
		});
		const data = new Float32Array(width * height * 4);
		for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(run([(x + 0.5) / width, 1 - (y + 0.5) / height]), (y * width + x) * 4);
		input = { width, height, data };
	}
	const out = input.data.slice();
	for (let i = 0; i < out.length; i += 4) for (let c = 0; c < 3; c++) out[i + c] = out[i + 3] > 0 ? out[i + c] / out[i + 3] : 0;
	return { width, height, data: out };
}
