// Bundles scripts/shader-lab-entry.ts for a bare browser window. The real
// registries pull in the whole editor (and its WebAssembly), so they are
// swapped for tiny stand-ins that behave the same for effects.
import path from "node:path";

const out = process.argv[2];
if (!out) throw new Error("usage: bun scripts/build-shader-lab.ts <out dir>");

const result = await Bun.build({
	entrypoints: [path.resolve(import.meta.dir, "shader-lab-entry.ts")],
	outdir: out,
	naming: "lab.js",
	target: "browser",
	plugins: [
		{
			name: "lab-stand-ins",
			setup(build) {
				build.onLoad({ filter: /src[\\/]effects[\\/]registry\.ts$/ }, () => ({
					loader: "ts",
					contents: `
						export class EffectsRegistry {
							definitions = new Map();
							register({ key, definition }) { this.definitions.set(key, definition); }
							unregister(key) { this.definitions.delete(key); }
							has(key) { return this.definitions.has(key); }
							get(key) {
								const found = this.definitions.get(key);
								if (!found) throw new Error("Unknown effect " + key);
								return found;
							}
							getAll() { return [...this.definitions.values()]; }
						}
						export const effectsRegistry = new EffectsRegistry();`,
				}));
				build.onLoad({ filter: /src[\\/]params[\\/]registry\.ts$/ }, () => ({
					loader: "ts",
					contents: `
						export function buildDefaultParamValues(params) {
							const values = {};
							for (const param of params) values[param.key] = param.default;
							return values;
						}`,
				}));
			},
		},
	],
});
if (!result.success) {
	for (const log of result.logs) console.error(String(log));
	process.exit(1);
}
console.log("built", result.outputs.map((o) => o.path).join(", "));
