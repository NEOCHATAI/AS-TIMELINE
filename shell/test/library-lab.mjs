// Checks every item of the effects library on the GPU, in a bare window with no
// app build: does it compile, change the picture, start and end clean, repeat
// exactly, and how long does a 1080p frame take? Draws contact sheets to judge
// by eye into .cache/shader-lab.
//
//   node test/library-lab.mjs                  check public/library
//   node test/library-lab.mjs --dir <folder>   check another folder's json files
//   node test/library-lab.mjs --stills         also write the gallery stills, and
//                                              which effects need their alpha kept
//   ... --only transitions|effects  --match <text>  --no-build  --no-check

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os, { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";

const has = (flag) => process.argv.includes(flag);
const value = (flag) => (has(flag) ? process.argv[process.argv.indexOf(flag) + 1] : undefined);

// Child processes take this over: the check is long enough to be polite.
os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, "../../apps/web");
const out = path.resolve(here, "../../../.cache/shader-lab");
const folder = path.resolve(value("--dir") ?? path.join(web, "public/library"));
mkdirSync(out, { recursive: true });
if (!has("--no-build")) {
	const bun = existsSync(path.join(homedir(), ".bun/bin/bun.exe")) ? path.join(homedir(), ".bun/bin/bun.exe") : "bun";
	execFileSync(bun, ["scripts/build-shader-lab.ts", out], { cwd: web, stdio: "ignore" });
}

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const app = await _electron.launch({
	executablePath: createRequire(import.meta.url)("electron"),
	args: ["--mute-audio", "--disable-features=CalculateNativeWinOcclusion", path.join(here, "lab", "main.cjs")],
	env,
});
const save = (file, url) => writeFileSync(file, Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));
let problems = 0;
try {
	const page = await app.firstWindow();
	const errors = [];
	page.on("console", (message) => message.type() === "error" && errors.push(message.text().slice(0, 300)));
	page.on("pageerror", (error) => errors.push(String(error)));
	await page.waitForFunction(() => Boolean(window.packLab), null, { timeout: 60_000 });
	await page.addScriptTag({ path: path.join(here, "lab", "library-page.js") });
	await page.evaluate(() => window.libraryLab.ready);

	for (const kind of ["transitions", "effects"]) {
		if (value("--only") && value("--only") !== kind) continue;
		const file = path.join(folder, `${kind}.json`);
		if (!existsSync(file)) continue;
		const library = JSON.parse(readFileSync(file, "utf8"));
		const wanted = value("--match")?.toLowerCase().split(",");
		const items = library.items.filter((item) => !wanted || wanted.some((text) => `${item.type} ${item.name}`.toLowerCase().includes(text)));
		const results = [];
		if (!has("--no-check")) {
			for (const item of items) {
				results.push(await page.evaluate(([entry, check]) => window.libraryLab[check](entry), [item, kind === "transitions" ? "checkTransition" : "checkEffect"]));
			}
			writeFileSync(path.join(out, `${kind}-report.json`), JSON.stringify(results, null, "\t"));
			const complain = (result) => {
				if (result.error) return [`doesn't compile: ${result.error.split("\n")[0]}`];
				const list = [];
				if (result.repeat > 0) list.push(`not repeatable (${result.repeat})`);
				if (result.frameMs > 33) list.push(`slow (${result.frameMs} ms at 1080p)`);
				if (kind === "transitions") {
					if (result.start.mean > 1 || result.start.far > 0.002) list.push(`start isn't A (${result.start.mean}, ${result.start.far})`);
					if (result.end.mean > 1 || result.end.far > 0.002) list.push(`end isn't B (${result.end.mean}, ${result.end.far})`);
					if (Math.min(result.fromA, result.fromB) < 1) list.push("does nothing half-way");
					if (result.alone.arrive0 > 3 || result.alone.leave1 > 3) list.push(`leftovers without a neighbour (${result.alone.arrive0}, ${result.alone.leave1})`);
					if (result.alone.arrive1 < 252 || result.alone.leave0 < 252) list.push(`see-through without a neighbour (${result.alone.arrive1}, ${result.alone.leave0})`);
				} else {
					if (result.change < 0.6) list.push(`changes nothing (${result.change}; defaults ${result.plain})`);
					if (result.light < 2 || result.alpha < 5) list.push(`empty picture (light ${result.light}, alpha ${result.alpha})`);
				}
				return list;
			};
			const bad = results.map((result) => [result, complain(result)]).filter(([, list]) => list.length > 0);
			problems += bad.length;
			console.log(`${kind}: ${results.length} checked, ${bad.length} with remarks`);
			for (const [result, list] of bad) console.log(`  ${result.name} [${result.type}]: ${list.join("; ")}`);
			const times = results.flatMap((result) => (result.frameMs ? [result.frameMs] : [])).sort((a, b) => a - b);
			const compiles = results.flatMap((result) => (result.compileMs ? [result.compileMs] : [])).sort((a, b) => a - b);
			const at = (list, share) => list[Math.floor((list.length - 1) * share)];
			console.log(`  1080p frame: median ${at(times, 0.5)} ms, 90% under ${at(times, 0.9)} ms, slowest ${at(times, 1)} ms; compile median ${at(compiles, 0.5)} ms, slowest ${at(compiles, 1)} ms`);
		}

		const failed = new Set(results.filter((result) => result.error).map((result) => result.type));
		const usable = items.filter((item) => !failed.has(item.type));
		if (!has("--no-sheets")) {
			const [perSheet, options] =
				kind === "transitions" ? [36, { columns: 2, frames: [0.08, 0.25, 0.5, 0.75, 0.92] }] : [48, { columns: 3, frames: [{}, { source: "scene", time: 2.6 }, { time: 5.1 }] }];
			for (let index = 0; index * perSheet < usable.length; index++) {
				const url = await page.evaluate(([entries, how]) => window.libraryLab.sheet(entries, how), [usable.slice(index * perSheet, (index + 1) * perSheet), options]);
				save(path.join(out, `${kind}-${index + 1}.png`), url);
			}
		}
		if (has("--stills")) {
			save(path.join(folder, `${kind}.webp`), await page.evaluate((entries) => window.libraryLab.sprites(entries), library.items));
			for (const result of results) {
				const item = library.items.find((entry) => entry.type === result.type);
				if (kind === "effects" && item.shader && !item.shader.generator && result.empty > 2) item.shader.keepAlpha = true;
			}
			writeFileSync(file, JSON.stringify(library));
			console.log(`  wrote ${kind}.webp`);
		}
	}
	if (errors.length > 0) console.log(`console errors: ${errors.length}\n  ${[...new Set(errors)].slice(0, 6).join("\n  ")}`);
} finally {
	await app.close();
}
process.exitCode = problems > 0 ? 1 : 0;
