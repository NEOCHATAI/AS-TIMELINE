// Imports packs made for other tools in a bare window (no app build) and checks
// the colours that come out against sums done by hand.
//
//   node test/packs-lab.mjs [--no-build]

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import os, { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { makeZip } from "./make-zip.mjs";

os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, "../../apps/web");
const fixtures = path.join(web, "src/packs/__tests__/fixtures");
if (!process.argv.includes("--no-build")) {
	const bun = existsSync(path.join(homedir(), ".bun/bin/bun.exe")) ? path.join(homedir(), ".bun/bin/bun.exe") : "bun";
	execFileSync(bun, ["scripts/build-shader-lab.ts", path.resolve(here, "../../../.cache/shader-lab")], { cwd: web, stdio: "ignore" });
}

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const app = await _electron.launch({
	executablePath: createRequire(import.meta.url)("electron"),
	args: ["--mute-audio", "--disable-features=CalculateNativeWinOcclusion", path.join(here, "lab", "main.cjs")],
	env,
});
let failed = 0;
let count = 0;
async function step(title, run) {
	count++;
	const started = Date.now();
	try {
		const note = await run();
		console.log(`PASS ${title}${note ? ` (${note})` : ""} [${Date.now() - started}ms]`);
	} catch (error) {
		failed++;
		console.log(`FAIL ${title}: ${String(error.message ?? error).split("\n").slice(0, 8).join(" | ").slice(0, 900)}`);
	}
}

try {
	const page = await app.firstWindow();
	page.on("pageerror", (error) => console.log("page error:", String(error).slice(0, 300)));
	await page.waitForFunction(() => Boolean(window.packLab), null, { timeout: 60_000 });
	await page.evaluate(() => {
		const { effectsRegistry, fxRenderer } = window.lab;
		const { importPackFiles, buildDefaults, listTransitions } = window.packLab;
		const SIZE = 64;
		const paint = (fill) => {
			const canvas = new OffscreenCanvas(SIZE, SIZE);
			const context = canvas.getContext("2d");
			if (typeof fill === "string") {
				context.fillStyle = fill;
				context.fillRect(0, 0, SIZE, SIZE);
			} else {
				for (const [color, x, y, w, h] of fill ?? []) {
					context.fillStyle = color;
					context.fillRect(x, y, w, h);
				}
			}
			return canvas;
		};
		const read = (canvas, spots) => {
			const context = new OffscreenCanvas(SIZE, SIZE).getContext("2d", { willReadFrequently: true });
			context.drawImage(canvas, 0, 0);
			return spots.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]);
		};
		window.trial = {
			async load(files) {
				const result = await importPackFiles(files.map(({ name, base64 }) => new File([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], name)));
				return { installed: result.installed, failed: result.failed, other: result.other.map((file) => ({ name: file.name, type: file.type, size: file.size })) };
			},
			effect({ type, fill, params, time = 0, spots = [[32, 32]] }) {
				const definition = effectsRegistry.get(type);
				const out = fxRenderer.apply({ source: paint(fill), width: SIZE, height: SIZE, effects: [{ type, time, params: { ...buildDefaults(definition.params), ...params } }] });
				return read(out, spots);
			},
			transition({ type, from, to, progress, params = {}, spots = [[32, 32]] }) {
				const item = window.packLab.transitionItem(type);
				const side = (fill) => fill && { key: JSON.stringify(fill), black: () => paint(fill), white: null };
				const out = fxRenderer.transition({ item, params, progress, time: 0, width: SIZE, height: SIZE, from: side(from), to: side(to) });
				return read(out, spots);
			},
			list: () => ({ transitions: listTransitions().filter((entry) => entry.origin === "imported"), effects: window.packLab.listEffects().filter((entry) => entry.origin === "imported") }),
		};
	});
	const load = (files) =>
		page.evaluate((list) => window.trial.load(list), Object.entries(files).map(([name, content]) => ({ name, base64: Buffer.from(content).toString("base64") })));
	const fixture = (name) => readFileSync(path.join(fixtures, name));
	const effect = (options) => page.evaluate((o) => window.trial.effect(o), options);
	const transition = (options) => page.evaluate((o) => window.trial.transition(o), options);
	const near = (got, wanted, slack = 2) => got.forEach((value, i) => wanted[i] === undefined || assert.ok(Math.abs(value - wanted[i]) <= slack, `got ${got}, wanted ${wanted}`));
	const only = (result) => {
		assert.deepEqual(result.failed, []);
		assert.equal(result.installed.length, 1);
		return result.installed[0].type;
	};

	await step("a DCTL with every kind of control does the same sums as Resolve", async () => {
		const type = only(await load({ "print-look.dctl": fixture("print-look.dctl") }));
		const fill = "#804020";
		const [r, g, b] = [0x80, 0x40, 0x20].map((value) => value / 255);
		near((await effect({ type, fill }))[0], [0x80, 0x40, 0x20, 255], 1);
		near((await effect({ type, fill, params: { exposure: 1 } }))[0], [255, 0x80, 0x40]);
		near((await effect({ type, fill, params: { swapRB: true } }))[0], [0x20, 0x40, 0x80]);
		near((await effect({ type, fill, params: { curve: "1" } }))[0], [r * r * 255, g * g * 255, b * b * 255]);
		near((await effect({ type, fill, params: { curve: "2" } }))[0], [Math.sqrt(r) * 255, Math.sqrt(g) * 255, Math.sqrt(b) * 255]);
		near((await effect({ type, fill, params: { offset: 0.2 } }))[0], [(r + 0.2) * 255, (g + 0.2) * 255, (b + 0.2) * 255]);
		near((await effect({ type, fill, params: { steps: 3 } }))[0], [128, 128, 0]);
		near((await effect({ type, fill, params: { tint: "#ff0000" } }))[0], [0x80, 0, 0]);
	});

	await step("a DCTL that reads neighbours counts rows from the top", async () => {
		const type = only(await load({ "box-shift.dctl": fixture("box-shift.dctl") }));
		const fill = [["#ff0000", 0, 0, 64, 32], ["#0000ff", 0, 32, 64, 32]];
		const spots = [[32, 10], [32, 50]];
		assert.deepEqual((await effect({ type, fill, spots })).map((c) => c.slice(0, 3)), [[255, 0, 0], [0, 0, 255]]);
		near((await effect({ type, fill, spots, params: { shift: 32 } }))[0], [0, 0, 255]);
		const [edge] = await effect({ type, fill, spots: [[32, 31]], params: { radius: 2 } });
		near(edge, [153, 0, 102], 3);
	});

	await step("a DCTL transition mixes both pictures", async () => {
		const type = only(await load({ "diagonal-cut.dctl": fixture("diagonal-cut.dctl") }));
		const spots = [[4, 32], [60, 32]];
		const at = (progress) => transition({ type, from: "#ff0000", to: "#0000ff", progress, spots });
		for (const color of await at(0)) near(color, [255, 0, 0, 255], 1);
		for (const color of await at(1)) near(color, [0, 0, 255, 255], 1);
		const [left, right] = await at(0.5);
		near(left, [0, 0, 255]);
		near(right, [255, 0, 0]);
	});

	await step("an ISF effect with every kind of input", async () => {
		const type = only(await load({ "all-inputs.fs": fixture("all-inputs.fs") }));
		const fill = "#406080";
		near((await effect({ type, fill }))[0], [0x40, 0x60, 0x80, 255], 1);
		near((await effect({ type, fill, params: { amount: 1.5 } }))[0], [96, 144, 192]);
		near((await effect({ type, fill, params: { invert: true } }))[0], [191, 159, 127]);
		near((await effect({ type, fill, params: { tint: "#ff0000" } }))[0], [0x40, 0, 0]);
		near((await effect({ type, fill, params: { mode: "5" }, time: 2.5 }))[0], [127.5, 127.5, 127.5]);
		const halves = await effect({ type, fill, params: { mode: "1", amount: 2 }, spots: [[10, 32], [50, 32]] });
		near(halves[0], [128, 192, 255]);
		near(halves[1], [0x40, 0x60, 0x80]);
		// Up is up: shifting by half a picture brings the top down.
		const [top] = await effect({ type, fill: [["#ff0000", 0, 0, 64, 32], ["#0000ff", 0, 32, 64, 32]], params: { shift_y: 0.5 }, spots: [[32, 50]] });
		near(top, [255, 0, 0]);
	});

	await step("ISF passes use their own buffer sizes and keep bright values", async () => {
		const type = only(await load({ "two-pass.fs": fixture("two-pass.fs") }));
		near((await effect({ type, fill: "#c08040" }))[0], [0xc0, 0x80, 0x40, 255]);
		const [middle] = await effect({ type, fill: [["#ffffff", 0, 0, 32, 64], ["#000000", 32, 0, 32, 64]], spots: [[32, 32]] });
		assert.ok(middle[0] > 60 && middle[0] < 200, `the small buffer didn't blur: ${middle}`);
	});

	await step("an ISF generator goes over or behind the clip", async () => {
		const type = only(await load({ "stripes.fs": fixture("stripes.fs") }));
		const fill = [["#00ff00", 0, 0, 64, 32]];
		const spots = [[10, 10], [50, 10], [10, 50], [50, 50]];
		const over = await effect({ type, fill, spots });
		assert.deepEqual(over, [[255, 0, 0, 255], [0, 255, 0, 255], [255, 0, 0, 255], [0, 0, 0, 0]]);
		const under = await effect({ type, fill, spots, params: { pack_place: "under" } });
		assert.deepEqual(under, [[0, 255, 0, 255], [0, 255, 0, 255], [255, 0, 0, 255], [0, 0, 0, 0]]);
		near((await effect({ type, fill, spots, params: { pack_opacity: 50 } }))[0], [127, 127, 0, 255]);
		near((await effect({ type, fill, spots, params: { pack_blend: "add" } }))[0], [255, 255, 0, 255]);
	});

	await step("a GL transition with settings", async () => {
		const type = only(await load({ "soft-circle.glsl": fixture("soft-circle.glsl") }));
		const spots = [[32, 32], [1, 1]];
		const at = (progress, params) => transition({ type, from: "#ff0000", to: "#0000ff", progress, spots, params });
		assert.deepEqual(await at(0), [[255, 0, 0, 255], [255, 0, 0, 255]]);
		assert.deepEqual(await at(1), [[0, 0, 255, 255], [0, 0, 255, 255]]);
		assert.deepEqual(await at(0.5), [[0, 0, 255, 255], [255, 0, 0, 255]]);
		assert.deepEqual(await at(0.5, { center_x: 0, center_y: 1 }), [[255, 0, 0, 255], [0, 0, 255, 255]]);
		// Nothing arrives: the clip gives way to nothing at all.
		assert.deepEqual(await transition({ type, from: "#ff0000", to: null, progress: 0.5, spots }), [[0, 0, 0, 0], [255, 0, 0, 255]]);
	});

	await step("LUTs: .3dl, a HaldCLUT picture, and a photo that is neither", async () => {
		const swap = only(await load({ "swap.3dl": fixture("swap.3dl") }));
		near((await effect({ type: swap, fill: "#c08040" }))[0], [0x40, 0x80, 0xc0]);
		near((await effect({ type: swap, fill: "#c08040", params: { strength: 0 } }))[0], [0xc0, 0x80, 0x40]);
		const [hald, photo] = await page.evaluate(async () => {
			const make = async (color) => {
				const canvas = new OffscreenCanvas(64, 64);
				const context = canvas.getContext("2d");
				const image = context.createImageData(64, 64);
				for (let i = 0; i < 4096; i++) image.data.set([...color(i), 255], i * 4);
				context.putImageData(image, 0, 0);
				const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
				return btoa(String.fromCharCode(...bytes));
			};
			return [
				await make((i) => [255 - (i % 16) * 17, 255 - (Math.floor(i / 16) % 16) * 17, 255 - Math.floor(i / 256) * 17]),
				await make((i) => [i % 64, Math.floor(i / 64) * 4, 90]),
			];
		});
		const negative = only(await load({ "negative.png": Buffer.from(hald, "base64") }));
		near((await effect({ type: negative, fill: "#c08040" }))[0], [63, 127, 191]);
		const result = await load({ "holiday.png": Buffer.from(photo, "base64") });
		assert.deepEqual([result.installed, result.failed, result.other.map((file) => file.name)], [[], [], ["holiday.png"]]);
	});

	await step("a zip: licence, junk, a two-part effect, other people's files", async () => {
		const zip = makeZip({
			"Neat Pack/LICENSE.txt": "MIT License\n\nPermission is hereby granted, free of charge, ...",
			"Neat Pack/effects/offset.fs": '/*{ "CREDIT": "by A Person", "CATEGORIES": ["Neat"], "INPUTS": [{"NAME":"inputImage","TYPE":"image"},{"NAME":"by","TYPE":"float","MIN":0,"MAX":1,"DEFAULT":0.5}] }*/\nvarying vec2 left_coord;\nvoid main() { gl_FragColor = IMG_NORM_PIXEL(inputImage, left_coord); }',
			"Neat Pack/effects/offset.vs": "varying vec2 left_coord;\nvoid main() { isf_vertShaderInit(); left_coord = isf_FragNormCoord + vec2(by, 0.0); }",
			"Neat Pack/circle.glsl": fixture("soft-circle.glsl"),
			"Neat Pack/title.ttf": "not really a font",
			"Neat Pack/preset.ffx": "RIFX",
			"Neat Pack/readme.md": "hello",
			"__MACOSX/Neat Pack/._offset.fs": "junk",
			"../../escape.fs": "junk",
		});
		const result = await load({ "neat-pack.zip": zip });
		assert.deepEqual(result.installed.map((entry) => entry.name).sort(), ["Circle", "Offset"]);
		assert.deepEqual(result.other.map(({ name, type }) => [name, type]), [["title.ttf", "font/ttf"]]);
		assert.equal(result.failed.length, 1);
		assert.match(result.failed[0].reason, /After Effects/);
		const type = result.installed.find((entry) => entry.name === "Offset").type;
		near((await effect({ type, fill: [["#ff0000", 0, 0, 32, 64], ["#0000ff", 32, 0, 32, 64]], spots: [[10, 32]] }))[0], [0, 0, 255]);
		const entry = (await page.evaluate(() => window.trial.list())).effects.find((candidate) => candidate.type === type);
		assert.deepEqual({ author: entry.author, licence: entry.licence, source: entry.source, isBuiltin: entry.isBuiltin, category: entry.category }, { author: "A Person", licence: "MIT", source: "Neat Pack", isBuiltin: false, category: "Neat" });
	});

	await step("files that can't work are refused with a reason", async () => {
		const result = await load({
			"remembers.fs": fixture("remembers.fs"),
			"listens.fs": fixture("listens.fs"),
			"broken.glsl": "vec4 transition(vec2 uv) { return getFromColor(uv) + nonsense; }",
			"half.vs": "void main() { isf_vertShaderInit(); }",
			"fake.zip": "PK no",
			"locked.dctle": "xx",
			"empty.cube": "",
		});
		assert.equal(result.installed.length, 0);
		assert.equal(result.failed.length, 7);
		const reason = (name) => result.failed.find((entry) => entry.name === name).reason;
		assert.match(reason("remembers.fs"), /persistent/);
		assert.match(reason("listens.fs"), /audio/);
		assert.match(reason("broken.glsl"), /doesn't compile: .*nonsense/);
		assert.match(reason("half.vs"), /\.fs/);
		assert.match(reason("locked.dctle"), /encrypted/);
	});

	await step("a shader that never ends can't take the GPU with it", async () => {
		const started = Date.now();
		const result = await load({ "never-ends.glsl": fixture("never-ends.glsl") });
		const took = Date.now() - started;
		assert.ok(took < 8000, `it took ${took} ms`);
		const swap = only(await load({ "swap.3dl": fixture("swap.3dl") }));
		near((await effect({ type: swap, fill: "#c08040" }))[0], [0x40, 0x80, 0xc0]);
		return result.failed[0]?.reason ?? "it ran within the limit";
	});
} finally {
	await app.close();
}
console.log(`${count - failed}/${count} steps passed`);
process.exitCode = failed ? 1 : 0;
