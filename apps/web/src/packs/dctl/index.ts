// DaVinci Resolve's per-pixel shaders (.dctl) as effects and transitions.

import type { ParamDefinition } from "@/params";
import { MAX_SHADER_CHARS, stripComments, titleCase } from "../glsl";
import { niceStep, numberSetting, toHex, uniqueKey } from "../settings";
import { PackError, type PackItem, type PackUniform } from "../types";
import { dctlName, transpileDctl, type DctlSetting } from "./transpile";

export function looksLikeDctl(source: string): boolean {
	return /__DEVICE__|DEFINE_UI_PARAMS/.test(source);
}

/** Splits on commas outside brackets. */
function splitTop(text: string): string[] {
	const parts = [""];
	let depth = 0;
	for (const char of text) {
		if (char === "{" || char === "(") depth++;
		if (char === "}" || char === ")") depth--;
		if (char === "," && depth === 0) parts.push("");
		else parts[parts.length - 1] += char;
	}
	return parts.map((part) => part.trim());
}

const unquote = (text: string) => text.replace(/^"|"$/g, "").trim();
const entries = (text: string | undefined) => splitTop((text ?? "").replace(/^\{|\}$/g, "")).map(unquote).filter(Boolean);

/** Pulls the macros that build Resolve's panel out of the source. */
function readSettings(source: string) {
	const params: ParamDefinition[] = [];
	const uniforms: PackUniform[] = [];
	const settings: DctlSetting[] = [];
	const enumerators = new Map<string, number>();
	const taken = new Set<string>();
	let body = "";
	let from = 0;
	const macro = /\b(DEFINE_UI_PARAMS|DEFINE_UI_TOOLTIP|DEFINE_DCTL_ALPHA_MODE_STRAIGHT)\b\s*(\()?/g;
	for (let match = macro.exec(source); match; match = macro.exec(source)) {
		body += source.slice(from, match.index);
		if (!match[2]) {
			from = macro.lastIndex;
			continue;
		}
		let depth = 1;
		let end = macro.lastIndex;
		while (end < source.length && depth > 0) {
			if (source[end] === "(") depth++;
			if (source[end] === ")") depth--;
			end++;
		}
		if (depth > 0) throw new PackError("one of its settings is never closed");
		const inside = source.slice(macro.lastIndex, end - 1);
		from = end;
		macro.lastIndex = end;
		if (match[1] !== "DEFINE_UI_PARAMS") continue;

		const [name, rawLabel = "", kind = "", ...rest] = splitTop(inside);
		if (!/^[A-Za-z_]\w*$/.test(name)) throw new PackError(`it has a setting this app can't read ("${name}")`);
		const label = unquote(rawLabel) || name;
		const key = uniqueKey(name, taken);
		const number = (index: number) => {
			const value = Number.parseFloat(rest[index] ?? "");
			return Number.isFinite(value) ? value : undefined;
		};
		const add = (type: DctlSetting["type"], param: ParamDefinition) => {
			params.push(param);
			settings.push({ name, type });
			uniforms.push(
				type === "vec3"
					? { name: dctlName(name), type, from: { kind: "color", param: key, alpha: 1 } }
					: { name: dctlName(name), type, from: { kind: "components", values: [{ param: key }] } },
			);
		};
		if (kind === "DCTLUI_SLIDER_FLOAT" || kind === "DCTLUI_SLIDER_INT") {
			const whole = kind.endsWith("INT");
			const setting = numberSetting({ key, label, value: number(0) ?? 0, min: number(1), max: number(2), whole });
			const step = number(3);
			if (setting.type === "number" && step && step > 0) setting.step = whole ? Math.max(1, Math.round(step)) : Math.min(step, niceStep(setting.min, setting.max ?? 1));
			add(whole ? "int" : "float", setting);
		} else if (kind === "DCTLUI_VALUE_BOX") {
			add("float", { ...numberSetting({ key, label, value: number(0) ?? 0, min: -100_000, max: 100_000 }), step: 0.01 } as ParamDefinition);
		} else if (kind === "DCTLUI_CHECK_BOX") {
			add("int", { key, label, type: "boolean", default: (number(0) ?? 0) > 0 });
		} else if (kind === "DCTLUI_COMBO_BOX") {
			const names = entries(rest[1]);
			const labels = entries(rest[2]);
			if (names.length === 0) throw new PackError(`the list "${label}" has no choices`);
			names.forEach((id, index) => {
				if (/^[A-Za-z_]\w*$/.test(id)) enumerators.set(id, index);
			});
			const value = Math.min(names.length - 1, Math.max(0, Math.round(number(0) ?? 0)));
			add("int", { key, label, type: "select", default: String(value), options: names.map((id, index) => ({ value: String(index), label: labels[index] ?? id })) });
		} else if (kind === "DCTLUI_COLOR_PICKER") {
			add("vec3", { key, label, type: "color", default: toHex([number(0) ?? 1, number(1) ?? 1, number(2) ?? 1]) });
		} else {
			throw new PackError(`it has a setting of a kind this app doesn't know (${kind || "none"})`);
		}
	}
	return { params, uniforms, settings, enumerators, body: body + source.slice(from) };
}

export function parseDctl({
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
	if (source.length > MAX_SHADER_CHARS) throw new PackError("the shader is too long");
	const { params, uniforms, settings, enumerators, body } = readSettings(stripComments(source));
	const program = transpileDctl({ source: body, settings, enumerators, trusted });
	const isTransition = program.entry === "transition";
	const pixel = "ivec2 size = ivec2(pk_size()); vec2 at = vec2(uv.x, 1.0 - uv.y) * vec2(size); ivec2 p = clamp(ivec2(floor(at)), ivec2(0), size - 1);";
	const channels = Array.from({ length: program.args.length - 4 }, (_, index) => (program.entry === "pixel" ? `c.${"rgba"[index]}` : String(index)));
	const call = `${dctlName(isTransition ? "transition" : "transform")}(size.x, size.y, p.x, p.y, ${channels.join(", ")})`;
	const result = program.returns === "vec4" ? `return ${call};` : `return vec4(${call}, c.a);`;
	const entry = isTransition ? `vec4 transition(vec2 uv) { ${pixel} vec4 c = vec4(1.0); ${result} }` : `vec4 pk_dctl(vec2 uv) { ${pixel} vec4 c = pk_source(uv); ${result} }`;
	const name = titleCase(fileName.replace(/\.[^.]+$/, ""));
	return {
		version: 1,
		type,
		kind: isTransition ? "transition" : "effect",
		format: "dctl",
		name,
		category: "Imported",
		keywords: ["dctl", "resolve", ...name.toLowerCase().split(" ")],
		source: from,
		params,
		shader: { fragment: `${program.glsl}\n${entry}`, uniforms },
	};
}
