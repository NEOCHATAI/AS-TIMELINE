// Makes public/library/{effects,transitions}.json from checkouts of the two
// MIT shader collections the library is picked from.
//
//   bun scripts/build-library.ts <folder with gl-transitions and ISF-Files> [out dir]
//
// Then run shell/test/library-lab.mjs: it checks every item on the GPU and
// draws the thumbnail sheets.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseGlTransition } from "@/packs/gl-transition";
import { slugify } from "@/packs/glsl";
import { parseIsf } from "@/packs/isf";
import type { PackItem } from "@/packs/types";
import { EFFECT_PICKS } from "./library/effects";
import { TRANSITION_PICKS } from "./library/transitions";

const [collections, out = path.resolve(import.meta.dir, "../public/library")] = process.argv.slice(2);
if (!collections) throw new Error("usage: bun scripts/build-library.ts <folder with gl-transitions and ISF-Files> [out dir]");

const failed: string[] = [];
const attempt = <T,>(name: string, make: () => T): T[] => {
	try {
		return [make()];
	} catch (error) {
		failed.push(`${name}: ${error instanceof Error ? error.message : error}`);
		return [];
	}
};
const words = (...texts: Array<string | undefined>) => [
	...new Set(texts.flatMap((text) => (text ?? "").toLowerCase().split(/[\s,/&]+/)).filter((word) => word.length > 1)),
];

const glFolder = [path.join(collections, "gl-transitions/transitions"), path.join(collections, "gl-transitions")].find((folder) => existsSync(folder) && readdirSync(folder).some((name) => name.endsWith(".glsl")));
const isfFolder = path.join(collections, "ISF-Files/ISF");
if (!glFolder || !existsSync(isfFolder)) throw new Error("gl-transitions or ISF-Files not found");

const transitions = TRANSITION_PICKS.flatMap(([file, name, category, keywords, preview]) =>
	attempt(file, (): PackItem => {
		const source = readFileSync(path.join(glFolder, `${file}.glsl`), "utf8");
		const item = parseGlTransition({ type: `gl-${slugify(file)}`, fileName: `${file}.glsl`, source, from: "GL Transitions", trusted: true });
		return { ...item, name, category, keywords: words(name, keywords, ...item.keywords), ...(preview !== undefined && { preview }) };
	}),
);

const effects = EFFECT_PICKS.flatMap(([file, name, category, keywords, start = {}, sample]) =>
	attempt(file, (): PackItem => {
		const read = (ending: string) => (existsSync(path.join(isfFolder, file + ending)) ? readFileSync(path.join(isfFolder, file + ending), "utf8") : undefined);
		const source = read(".fs");
		if (!source) throw new Error("not in the collection");
		const item = parseIsf({ type: `isf-${slugify(file)}`, fileName: `${file}.fs`, source, vertexSource: read(".vs"), from: "ISF Files by VIDVOX", trusted: true });
		if (item.kind !== "effect") throw new Error("not an effect");
		for (const key of Object.keys({ ...start, ...sample })) {
			if (!item.params.some((param) => param.key === key)) throw new Error(`it has no setting called "${key}"`);
		}
		const params = item.params.map((param) => (param.key in start ? ({ ...param, default: start[param.key] } as typeof param) : param));
		return { ...item, params, name, category, licence: "MIT", author: item.author || "VIDVOX", keywords: words(name, keywords, ...item.keywords), ...(sample && { sample }) };
	}),
);

mkdirSync(out, { recursive: true });
for (const [name, items] of Object.entries({ transitions, effects })) {
	const text = JSON.stringify({ items });
	writeFileSync(path.join(out, `${name}.json`), text);
	console.log(`${name}: ${items.length} items, ${Math.round(text.length / 1024)} KB`);
}
if (failed.length > 0) console.log(`\nleft out:\n${failed.join("\n")}`);
