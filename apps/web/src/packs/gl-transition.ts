// GL Transitions (.glsl): `vec4 transition(vec2 uv)` that mixes getFromColor
// and getToColor as `progress` runs from 0 to 1. Settings are uniforms with
// their default in a comment: `uniform float zoom; // = 0.8`.

import type { ParamDefinition } from "@/params";
import { convertGlsl, definesFunction } from "./convert";
import { humanize, isReservedWord, titleCase } from "./glsl";
import { numberSetting, toHex, uniqueKey } from "./settings";
import { PackError, type PackItem, type PackUniform } from "./types";

const COLOR_NAME = /colou?r|\bbg\b|background|tint|paper|ink$|backdrop/i;
const SIZES: Record<string, number> = { float: 1, int: 1, bool: 1, vec2: 2, vec3: 3, vec4: 4, ivec2: 2, ivec3: 3, ivec4: 4 };

export function looksLikeGlTransition(source: string): boolean {
	return /\bvec4\s+transition\s*\(\s*(?:in\s+)?(?:highp\s+|mediump\s+)?vec2\s+\w+/.test(source);
}

/** The numbers inside `vec2(0.5, 0.5)`, `0.8`, `true` ... */
function readDefault(text: string, size: number): number[] | null {
	const value = text.replace(/^\s*=\s*/, "").trim();
	if (/^(true|false)\b/.test(value)) return [value.startsWith("true") ? 1 : 0];
	const inside = /^i?vec[234]\s*\(([^)]*)\)/.exec(value)?.[1] ?? /^([-+]?[\d.]+(?:e[-+]?\d+)?)/i.exec(value)?.[1];
	if (inside === undefined) return null;
	const numbers = inside.split(",").map((part) => {
		const [top, bottom] = part.split("/").map(Number.parseFloat);
		return bottom ? top / bottom : top;
	});
	if (numbers.some((number) => !Number.isFinite(number))) return null;
	return numbers.length === 1 ? Array.from({ length: size }, () => numbers[0]) : numbers;
}

interface Hints {
	range?: [number, number];
	color?: boolean;
}

/** `// @range(0, 20) Gap between ...` in the comment lines above a uniform. */
function readHints(lines: readonly string[], index: number): Hints {
	const hints: Hints = {};
	for (let i = index - 1; i >= 0; i--) {
		const comment = /^\s*\/\/(.*)$/.exec(lines[i])?.[1]?.trim();
		if (comment === undefined || /^(author|licen[sc]e|description|tags|preview)\s*:/i.test(comment)) break;
		const range = /@range\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)/.exec(comment);
		if (range) hints.range = [Number(range[1]), Number(range[2])];
		if (/@color\b/.test(comment)) hints.color = true;
	}
	return hints;
}

export function readMetadata(source: string) {
	const field = (names: string) => new RegExp(`^[\\s/*]*(?:${names})\\s*:\\s*(.+?)\\s*(?:\\*/)?$`, "im").exec(source)?.[1]?.trim();
	return {
		author: field("author"),
		licence: field("licen[sc]e"),
		description: field("description"),
		tags: (field("tags") ?? "").split(",").map((tag) => tag.trim().toLowerCase()).filter(Boolean),
		preview: Number(field("preview") ?? Number.NaN),
	};
}

function readUniforms(source: string): { params: ParamDefinition[]; uniforms: PackUniform[]; body: string } {
	const params: ParamDefinition[] = [];
	const uniforms: PackUniform[] = [];
	const taken = new Set<string>();
	const lines = source.split(/\r?\n/);
	const body = lines.map((line, index) => {
		const match = /^\s*uniform\s+(?:(?:highp|mediump|lowp)\s+)?(\w+)\s+([^;]+);\s*(?:(?:\/\/|\/\*)(.*))?$/.exec(line);
		if (!match) return line;
		// Older files keep the default inside: `uniform vec3 color /* = vec3(0.9) */;`
		const [, glslType, declared, trailing = ""] = match;
		const names = declared.replace(/\/\*.*?\*\//g, "");
		const comment = /\/\*(.*?)\*\//.exec(declared)?.[1] ?? trailing;
		if (/^sampler/.test(glslType)) throw new PackError(`it needs an extra picture ("${names.trim()}")`);
		const size = SIZES[glslType];
		if (!size) throw new PackError(`it has a setting of a type this app doesn't know (${glslType})`);
		const hints = readHints(lines, index);
		for (const part of names.split(",")) {
			const [name, inline] = part.split("=").map((piece) => piece.trim());
			if (!/^[A-Za-z_]\w*$/.test(name)) throw new PackError(`it has a setting this app can't read ("${part.trim()}")`);
			if (["progress", "ratio", "from", "to"].includes(name)) continue;
			const defaults = readDefault(inline ?? comment, size) ?? Array.from({ length: size }, () => (glslType === "bool" ? 0 : size >= 3 ? 0 : 0.5));
			while (defaults.length < size) defaults.push(1);
			const type = glslType as PackUniform["type"];
			const label = humanize(name);
			const key = uniqueKey(name, taken);
			if (type === "bool") {
				params.push({ key, label, type: "boolean", default: defaults[0] > 0 });
				uniforms.push({ name, type, from: { kind: "components", values: [{ param: key }] } });
			} else if ((type === "vec3" || type === "vec4") && (hints.color || COLOR_NAME.test(name) || type === "vec4")) {
				params.push({ key, label, type: "color", default: toHex(defaults) });
				uniforms.push({ name, type, from: { kind: "color", param: key, alpha: defaults[3] ?? 1 } });
			} else {
				const whole = type.startsWith("i");
				const axes = size === 1 ? [""] : ["X", "Y", "Z", "W"].slice(0, size);
				const values = axes.map((axis, i) => {
					const setting = numberSetting({
						key: axis ? uniqueKey(`${name}_${axis.toLowerCase()}`, taken) : key,
						label: axis ? `${label} ${axis}` : label,
						value: defaults[i],
						min: hints.range?.[0] ?? (size > 1 && /direction|offset|vector/i.test(name) ? -1 : undefined),
						max: hints.range?.[1],
						whole,
					});
					params.push(setting);
					return { param: setting.key };
				});
				uniforms.push({ name, type, from: { kind: "components", values } });
			}
		}
		return "";
	});
	return { params, uniforms, body: body.join("\n") };
}

export function parseGlTransition({
	type,
	fileName,
	source,
	from,
	trusted,
}: {
	type: string;
	fileName: string;
	source: string;
	from: string;
	trusted?: boolean;
}): PackItem {
	if (!looksLikeGlTransition(source) || !definesFunction(source, "transition")) {
		throw new PackError("it has no `vec4 transition(vec2 uv)` function");
	}
	const { author, licence, description, tags, preview } = readMetadata(source);
	const { params, uniforms, body } = readUniforms(source);
	const renames: Record<string, string> = {};
	for (const uniform of uniforms) {
		if (!isReservedWord(uniform.name)) continue;
		renames[uniform.name] = `pk_${uniform.name}`;
		uniform.name = renames[uniform.name];
	}
	const name = titleCase(fileName.replace(/\.[^.]+$/, ""));
	return {
		version: 1,
		type,
		kind: "transition",
		format: "gl-transition",
		name,
		category: "Imported",
		keywords: [...new Set([...tags, ...name.toLowerCase().split(" ")])].slice(0, 12),
		description,
		author,
		licence,
		source: from,
		params,
		shader: { fragment: convertGlsl(body, { renames, trusted }), uniforms },
		preview: preview > 0 && preview < 1 ? preview : undefined,
	};
}

