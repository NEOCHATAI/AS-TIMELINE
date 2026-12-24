// Interactive Shader Format files (.fs): a JSON header in the first comment,
// then GLSL. Filters become effects, generators become backgrounds, and files
// with a startImage and an endImage become transitions.

import type { ParamDefinition } from "@/params";
import { convertGlsl, definesFunction } from "./convert";
import { humanize, isReservedWord, titleCase } from "./glsl";
import { GENERATOR_SETTINGS, numberSetting, toHex, uniqueKey } from "./settings";
import { PackError, type PackItem, type PackPass, type PackUniform } from "./types";

interface IsfInput {
	NAME?: unknown;
	TYPE?: unknown;
	LABEL?: unknown;
	DEFAULT?: unknown;
	MIN?: unknown;
	MAX?: unknown;
	VALUES?: unknown;
	LABELS?: unknown;
}

interface IsfHeader {
	DESCRIPTION?: unknown;
	CREDIT?: unknown;
	CATEGORIES?: unknown;
	INPUTS?: unknown;
	PASSES?: unknown;
	IMPORTED?: unknown;
	PERSISTENT_BUFFERS?: unknown;
}

const RENAMES = {
	gl_FragColor: "isf_FragColor",
	main: "isf_main",
	vv_FragNormCoord: "isf_FragNormCoord",
	vv_vertShaderInit: "isf_vertShaderInit",
};
const MAX_PASSES = 16;

export function looksLikeIsf(source: string): boolean {
	return /^\s*\/\*\s*\{/.test(source);
}

function readHeader(source: string): { header: IsfHeader; body: string } {
	const match = /^\s*\/\*([\s\S]*?)\*\//.exec(source);
	if (!match) throw new PackError("it has no ISF header (the JSON comment at the top)");
	const body = source.slice(match[0].length);
	const lenient = () =>
		match[1]
			.replace(/,(\s*[}\]])/g, "$1")
			.replace(/\t/g, " ")
			.replace(/([:[,\s])\.(\d)/g, "$10.$2")
			.replace(/(\d)\.(\s*[,}\]])/g, "$1.0$2");
	for (const text of [match[1], lenient()]) {
		try {
			const header = JSON.parse(text) as unknown;
			if (typeof header === "object" && header !== null && !Array.isArray(header)) return { header, body };
		} catch {
			// Try the more forgiving reading next.
		}
	}
	throw new PackError("its ISF header isn't valid JSON");
}

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const numbers = (value: unknown): number[] => list(value).map(Number).filter(Number.isFinite);

function readInput({
	input,
	taken,
	params,
	uniforms,
}: {
	input: IsfInput;
	taken: Set<string>;
	params: ParamDefinition[];
	uniforms: PackUniform[];
}): void {
	const name = text(input.NAME);
	const type = text(input.TYPE).toLowerCase();
	const label = text(input.LABEL) || humanize(name);
	const add = (param: ParamDefinition) => {
		params.push(param);
		return { param: param.key };
	};
	const key = uniqueKey(name, taken);

	if (type === "float") {
		const value = Number(input.DEFAULT ?? input.MIN ?? 0) || 0;
		uniforms.push({ name, type: "float", from: { kind: "components", values: [add(numberSetting({ key, label, value, min: input.MIN, max: input.MAX }))] } });
	} else if (type === "bool" || type === "event") {
		const value = input.DEFAULT === true || Number(input.DEFAULT) > 0;
		uniforms.push({ name, type: "bool", from: { kind: "components", values: [add({ key, label, type: "boolean", default: type === "bool" && value })] } });
	} else if (type === "long") {
		const values = numbers(input.VALUES);
		const labels = list(input.LABELS).map(String);
		const value = Number(input.DEFAULT ?? values[0] ?? input.MIN ?? 0) || 0;
		const param: ParamDefinition =
			values.length > 1
				? {
						key,
						label,
						type: "select",
						default: String(values.includes(value) ? value : values[0]),
						options: values.map((option, index) => ({ value: String(option), label: labels[index] ?? String(option) })),
					}
				: numberSetting({ key, label, value, min: input.MIN, max: input.MAX, whole: true });
		uniforms.push({ name, type: "int", from: { kind: "components", values: [add(param)] } });
	} else if (type === "color") {
		const value = numbers(input.DEFAULT);
		params.push({ key, label, type: "color", default: toHex(value.length >= 3 ? value : [1, 1, 1]) });
		uniforms.push({ name, type: "vec4", from: { kind: "color", param: key, alpha: value[3] ?? 1 } });
	} else if (type === "point2d") {
		const [value, min, max] = [numbers(input.DEFAULT), numbers(input.MIN), numbers(input.MAX)];
		uniforms.push({
			name,
			type: "vec2",
			from: {
				kind: "components",
				values: ["X", "Y"].map((axis, i) =>
					add(
						numberSetting({
							key: uniqueKey(`${name}_${axis.toLowerCase()}`, taken),
							label: `${label} ${axis}`,
							value: value[i] ?? 0.5,
							min: min[i] ?? (value[i] === undefined ? 0 : undefined),
							max: max[i] ?? (value[i] === undefined ? 1 : undefined),
						}),
					),
				),
			},
		});
	} else if (type === "audio" || type === "audiofft") {
		throw new PackError("it reacts to live audio, which can't be scrubbed or exported");
	} else {
		throw new PackError(`it has an input of a type this app doesn't know ("${type || "none"}")`);
	}
}

function readPasses(header: IsfHeader): PackPass[] {
	const persistent = header.PERSISTENT_BUFFERS;
	if (persistent && (Array.isArray(persistent) ? persistent.length : Object.keys(persistent).length) > 0) {
		throw new PackError("it remembers earlier frames (persistent buffers), so scrubbing and export wouldn't match");
	}
	const passes = list(header.PASSES).map((raw): PackPass => {
		const pass = (raw ?? {}) as Record<string, unknown>;
		if (pass.PERSISTENT === true || Number(pass.PERSISTENT) > 0 || text(pass.PERSISTENT).toLowerCase() === "true") {
			throw new PackError("it remembers earlier frames (persistent buffers), so scrubbing and export wouldn't match");
		}
		const size = (value: unknown) => (value === undefined || value === "" ? undefined : String(value).slice(0, 200));
		const target = text(pass.TARGET);
		if (target && !/^[A-Za-z_]\w*$/.test(target)) throw new PackError(`it has a buffer with an odd name ("${target}")`);
		return {
			target: target || undefined,
			width: size(pass.WIDTH),
			height: size(pass.HEIGHT),
			float: pass.FLOAT === true || Number(pass.FLOAT) > 0 || undefined,
		};
	});
	if (passes.length > MAX_PASSES) throw new PackError(`it draws ${passes.length} times per frame; the limit is ${MAX_PASSES}`);
	// The last run is always the result.
	if (passes.length > 0) passes[passes.length - 1] = {};
	return passes;
}

export function parseIsf({
	type,
	fileName,
	source,
	vertexSource,
	from,
	trusted,
}: {
	type: string;
	fileName: string;
	source: string;
	vertexSource?: string;
	/** Pack or file name shown as the item's origin. */
	from: string;
	trusted?: boolean;
}): PackItem {
	const { header, body } = readHeader(source);
	const imported = header.IMPORTED;
	if (imported && (Array.isArray(imported) ? imported.length : Object.keys(imported).length) > 0) {
		throw new PackError("it needs extra pictures that come as separate files (IMPORTED)");
	}
	const inputs = list(header.INPUTS).filter((input): input is IsfInput => typeof input === "object" && input !== null);
	for (const input of inputs) {
		if (!/^[A-Za-z_]\w*$/.test(text(input.NAME))) throw new PackError("one of its inputs has no usable name");
	}
	const images = inputs.filter((input) => text(input.TYPE).toLowerCase() === "image").map((input) => text(input.NAME));
	const isTransition = images.includes("startImage") && images.includes("endImage");
	const allowed = isTransition ? ["startImage", "endImage"] : ["inputImage"];
	const extra = images.filter((name) => !allowed.includes(name));
	if (extra.length > 0) throw new PackError(`it needs a second picture ("${extra[0]}")`);
	const generator = !isTransition && !images.includes("inputImage");

	const params: ParamDefinition[] = [];
	const uniforms: PackUniform[] = [];
	const taken = new Set(GENERATOR_SETTINGS.map((setting) => setting.key));
	for (const input of inputs) {
		if (text(input.TYPE).toLowerCase() === "image") continue;
		if (isTransition && text(input.NAME) === "progress") continue;
		readInput({ input, taken, params, uniforms });
	}

	const passes = readPasses(header);
	if (isTransition && passes.length > 1) throw new PackError("transitions that draw in several passes aren't supported");
	const targets = passes.flatMap((pass) => (pass.target ? [pass.target] : []));
	// An input called "sample" or "filter" is fine in older GLSL only.
	const clashes: Record<string, string> = {};
	for (const uniform of uniforms) {
		if (!isReservedWord(uniform.name)) continue;
		clashes[uniform.name] = `pk_${uniform.name}`;
		uniform.name = clashes[uniform.name];
	}
	const renames = { ...clashes, ...RENAMES };
	const floats = uniforms.filter((uniform) => uniform.type === "float").map((uniform) => uniform.name);
	const options = { images: [...allowed, ...targets], trusted, floats };
	if (!definesFunction(body, "main")) throw new PackError("it has no main() function");

	const usesVertex = vertexSource !== undefined && definesFunction(vertexSource, "main");
	if (!usesVertex && /\b(?:varying|in)\s+(?:highp\s+|mediump\s+|lowp\s+)?(?:vec[234]|float)\s+(?!isf_|vv_)\w+\s*;/.test(body)) {
		throw new PackError("it comes in two parts: import the .vs file together with the .fs file (or both in a zip)");
	}
	const name = titleCase(fileName.replace(/\.[^.]+$/, ""));
	const categories = list(header.CATEGORIES).map(String);
	return {
		version: 1,
		type,
		kind: isTransition ? "transition" : "effect",
		format: "isf",
		name,
		category: generator ? "Backgrounds" : (categories[0] ?? "Imported"),
		keywords: [...new Set([...categories, ...name.split(" ")].map((word) => word.toLowerCase()))].slice(0, 12),
		description: text(header.DESCRIPTION).slice(0, 300) || undefined,
		author: text(header.CREDIT).replace(/^by\s+/i, "").slice(0, 120) || undefined,
		source: from,
		params: generator ? [...params, ...structuredClone(GENERATOR_SETTINGS)] : params,
		shader: {
			fragment: convertGlsl(body, { ...options, renames: { ...renames, varying: "in" } }),
			vertex: usesVertex ? convertGlsl(vertexSource, { ...options, renames: { ...renames, varying: "out", attribute: "in" } }) : undefined,
			uniforms,
			passes: passes.length > 1 ? passes : undefined,
			generator: generator || undefined,
		},
	};
}
