// The steps every imported GLSL shader goes through on its way to WebGL2.

import {
	avoidNewWords,
	constantNames,
	dropDesktopOnly,
	liftGlobals,
	limitLoops,
	MAX_SHADER_CHARS,
	nextCode,
	closing,
	printTokens,
	renameIdentifiers,
	tokenize,
	writeFloats,
	type Token,
} from "./glsl";
import { PackError } from "./types";

const BUILTIN_CALLS = new Set(
	"radians degrees sin cos tan asin acos atan pow exp log exp2 log2 sqrt inversesqrt abs sign floor ceil fract mod min max clamp mix step smoothstep length distance dot cross normalize true false".split(" "),
);

/** Directives that would clash with the header this app adds. */
function dropDirectives(tokens: Token[]): Token[] {
	const kept: Token[] = [];
	for (let i = 0; i < tokens.length; i++) {
		if (tokens[i].text === "#" && tokens[i].directive) {
			const word = tokens.slice(i + 1).find((token) => token.kind !== "space");
			if (word && ["version", "extension", "pragma", "line", "include"].includes(word.text)) {
				if (word.text === "include") throw new PackError("it needs another file (#include)");
				while (i < tokens.length && tokens[i].kind !== "newline") i++;
				if (i >= tokens.length) break;
			}
		}
		kept.push(tokens[i]);
	}
	return kept;
}

export interface ConvertOptions {
	renames: Record<string, string>;
	/** Picture names, read with IMG_NORM_PIXEL(name, ..) or texture2D(name, ..). */
	images?: readonly string[];
	/** Names of the settings that are fractions. */
	floats?: readonly string[];
	/** Written by us or already checked: no loop limits needed. */
	trusted?: boolean;
}

const IMAGE_CALLS: Record<string, string> = {
	IMG_NORM_PIXEL: "norm",
	IMG_PIXEL: "pixel",
	IMG_THIS_NORM_PIXEL: "this",
	IMG_THIS_PIXEL: "this",
	IMG_SIZE: "size",
	texture2D: "norm",
	texture: "norm",
	textureLod: "lod",
};

/** `IMG_PIXEL(inputImage, p)` becomes `isf_pixel_inputImage(p)`. */
function bindImages(tokens: Token[], images: ReadonlySet<string>): void {
	for (let i = 0; i < tokens.length; i++) {
		// Files from before IMG_SIZE() read these variables instead.
		const [, old, what] = /^_(\w+)_(imgRect|imgSize|flip)$/.exec(tokens[i].text) ?? [];
		if (old && images.has(old)) {
			const size = `isf_size_${old}()`;
			tokens[i] = { ...tokens[i], text: { imgRect: `vec4(0.0, 0.0, ${size})`, imgSize: size, flip: "false" }[what] ?? "" };
			continue;
		}
		const call = tokens[i].kind === "id" ? IMAGE_CALLS[tokens[i].text] : undefined;
		if (!call) continue;
		const skipSpace = (from: number) => {
			let at = from;
			while (tokens[at]?.kind === "space" || tokens[at]?.kind === "newline") at++;
			return at;
		};
		const open = skipSpace(i + 1);
		const name = skipSpace(open + 1);
		if (tokens[open]?.text !== "(" || !images.has(tokens[name]?.text)) continue;
		tokens[i] = { ...tokens[i], text: `isf_${call}_${tokens[name].text}` };
		tokens[name] = { ...tokens[name], kind: "space", text: "" };
		const comma = skipSpace(name + 1);
		if (tokens[comma]?.text === ",") tokens[comma] = { ...tokens[comma], kind: "space", text: "" };
	}
}

export function convertGlsl(source: string, options: ConvertOptions): string {
	if (source.length > MAX_SHADER_CHARS) throw new PackError("the shader is too long");
	const tokens = dropDirectives(tokenize(dropDesktopOnly(source)));
	const images = new Set(options.images ?? []);
	bindImages(tokens, images);
	renameIdentifiers(tokens, new Map(Object.entries(options.renames)));
	avoidNewWords(tokens);
	writeFloats(tokens, options.floats ?? []);
	const constants = constantNames(tokens);
	const later = liftGlobals(tokens, (name) => constants.has(name) || BUILTIN_CALLS.has(name));
	if (!options.trusted) limitLoops(tokens);
	return `${printTokens(tokens)}\nvoid pk_init() { ${later} }`;
}

/** Whether the shader has a function called `name`. */
export function definesFunction(source: string, name: string): boolean {
	const tokens = tokenize(source);
	for (let i = 0; i < tokens.length; i++) {
		if (tokens[i].text !== name || tokens[i].directive) continue;
		const open = nextCode(tokens, i + 1);
		if (tokens[open]?.text !== "(") continue;
		if (tokens[nextCode(tokens, closing(tokens, open) + 1)]?.text === "{") return true;
	}
	return false;
}
