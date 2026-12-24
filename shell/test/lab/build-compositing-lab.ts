// Bundles compositing-entry.ts for a bare window. What would pull in the whole
// editor and its WebAssembly is swapped for tiny stand-ins.
import path from "node:path";

const out = process.argv[2];
if (!out) throw new Error("usage: bun build-compositing-lab.ts <out dir>");

const STAND_INS: [RegExp, string][] = [
	[
		/src[\\/]effects[\\/]registry\.ts$/,
		`const all = new Map();
		export const effectsRegistry = {
			register: ({ key, definition }) => all.set(key, definition),
			has: (key) => all.has(key),
			get: (key) => all.get(key),
			getAll: () => [...all.values()],
		};`,
	],
	[/src[\\/]params[\\/]registry\.ts$/, `export const buildDefaultParamValues = (params) => Object.fromEntries(params.map((param) => [param.key, param.default]));`],
	[
		/src[\\/]masks[\\/]index\.ts$/,
		`import { diamondMaskDefinition as diamond } from "./builtin/definitions/diamond";
		import { ellipseMaskDefinition as ellipse } from "./builtin/definitions/ellipse";
		import { rectangleMaskDefinition as rectangle } from "./builtin/definitions/rectangle";
		const all = { diamond, ellipse, rectangle };
		export const getMaskDefinition = (type) => all[type];`,
	],
	[/src[\\/]compositing[\\/]controller\.ts$/, `export const isController = () => false;`],
];

const result = await Bun.build({
	entrypoints: [path.resolve(import.meta.dir, "compositing-entry.ts")],
	outdir: out,
	naming: "compositing-lab.js",
	target: "browser",
	plugins: [
		{
			name: "lab-stand-ins",
			setup(build) {
				for (const [filter, contents] of STAND_INS) build.onLoad({ filter }, () => ({ loader: "ts", contents }));
				build.onResolve({ filter: /^opencut-wasm$/ }, () => ({ path: "engine", namespace: "stand-in" }));
				build.onLoad({ filter: /.*/, namespace: "stand-in" }, () => ({
					loader: "ts",
					contents: `export const renderFrame = (frame) => globalThis.flatEngine.render(frame);
						export const getCompositorCanvas = () => globalThis.flatEngine.canvas;
						const TICKS = 120_000;
						export const TICKS_PER_SECOND = () => TICKS;
						export const mediaTimeFromSeconds = ({ seconds }) => Math.round(seconds * TICKS);
						export const mediaTimeToSeconds = ({ time }) => time / TICKS;
						const unused = () => { throw new Error("not in the lab"); };
						export { unused as lastFrameTime, unused as parseTimecode, unused as roundToFrame, unused as snappedSeekTime };`,
				}));
			},
		},
	],
});
if (!result.success) {
	for (const log of result.logs) console.error(String(log));
	process.exit(1);
}
