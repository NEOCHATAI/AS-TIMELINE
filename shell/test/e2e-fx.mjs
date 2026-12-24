// Checks transitions and effects in the real app by reading rendered pixels.
//
//   node test/e2e-fx.mjs
//   node test/e2e-fx.mjs --packaged "<path to AS TIMELINE.exe>"

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";

const shellRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sharp = createRequire(path.resolve(shellRoot, "../apps/web/package.json"))("sharp");
const work = path.resolve(shellRoot, "../../.cache/e2e-fx");
const [dataDir, out, fixtures] = ["data", "out", "fixtures"].map((name) => path.join(work, name));
rmSync(work, { recursive: true, force: true });
for (const dir of [dataDir, out, fixtures]) mkdirSync(dir, { recursive: true });

const ffmpeg = (...args) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args]);
const media = (name) => path.join(fixtures, name);
const solid = (color, name) =>
	ffmpeg("-f", "lavfi", "-i", `color=c=${color}:size=640x360:rate=30`, "-t", "3", "-c:v", "libx264", "-pix_fmt", "yuv420p", media(name));
solid("red", "red.mp4");
solid("blue", "blue.mp4");
ffmpeg("-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30", "-t", "3", "-c:v", "libx264", "-pix_fmt", "yuv420p", media("card.mp4"));

process.env.AS_TIMELINE_DATA = dataDir;
process.env.AS_TIMELINE_NO_LAUNCH = "1";
const { callTool } = await import("../agent/client.mjs");

const packagedAt = process.argv.indexOf("--packaged");
const env = { ...process.env, AS_TIMELINE_NO_FOCUS: "1" };
delete env.ELECTRON_RUN_AS_NODE;
// Off the screen, and still drawing there, so a test never lands on top of anything.
const flags = ["--mute-audio", "--disable-features=CalculateNativeWinOcclusion", "--disable-backgrounding-occluded-windows"];
const app = await _electron.launch({
	executablePath: packagedAt >= 0 ? process.argv[packagedAt + 1] : createRequire(import.meta.url)("electron"),
	args: packagedAt >= 0 ? flags : [...flags, shellRoot],
	env,
});
await app.firstWindow();
await app.evaluate(({ BrowserWindow }) => {
	for (const item of BrowserWindow.getAllWindows()) {
		item.setSkipTaskbar(true);
		item.setPosition(-5000, 100);
	}
});

const problems = [];
const results = [];
async function step(name, run) {
	try {
		await run();
		results.push(`PASS ${name}`);
	} catch (error) {
		results.push(`FAIL ${name}: ${error.message}`);
		process.exitCode = 1;
	}
	console.log(results.at(-1));
}

/** Renders a frame and returns a colour reader using 0..1 coordinates. */
async function frame(time, save) {
	const result = await callTool("capture_frame", { time, maxWidth: 320 });
	const png = Buffer.from(result.base64, "base64");
	if (save) await sharp(png).toFile(path.join(out, `${save}.png`));
	const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
	return {
		data,
		at(x, y) {
			const index = (Math.round(y * (info.height - 1)) * info.width + Math.round(x * (info.width - 1))) * 3;
			return [data[index], data[index + 1], data[index + 2]];
		},
	};
}

const kind = ([r, g, b]) => {
	if (r > 170 && g < 80 && b < 80) return "red";
	if (b > 170 && r < 80 && g < 80) return "blue";
	if (r < 40 && g < 40 && b < 40) return "black";
	if (r > 215 && g > 215 && b > 215) return "white";
	if (r > 80 && b > 80 && g < 70) return "purple";
	return `rgb(${r},${g},${b})`;
};
const difference = (a, b) => {
	let total = 0;
	for (let index = 0; index < a.data.length; index++) total += Math.abs(a.data[index] - b.data[index]);
	return total / a.data.length;
};

try {
	const window = await app.firstWindow();
	window.on("console", (message) => message.type() === "error" && problems.push(message.text()));
	window.on("pageerror", (error) => problems.push(String(error)));
	await window.waitForSelector("text=All projects", { timeout: 90_000 });

	const assets = {};
	let red;
	let blue;

	await step("set up red then blue on the main track", async () => {
		await callTool("create_project", { name: "FX", width: 1280, height: 720, fps: 30 });
		const { imported } = await callTool("import_media", { paths: ["red.mp4", "blue.mp4", "card.mp4"].map(media) });
		for (const asset of imported) assets[asset.name] = asset.mediaId;
		red = await callTool("add_clip", { mediaId: assets["red.mp4"] });
		blue = await callTool("add_clip", { mediaId: assets["blue.mp4"] });
		assert.equal(blue.start, 3);
		assert.equal(kind((await frame(2.9)).at(0.5, 0.5)), "red");
		assert.equal(kind((await frame(3.5)).at(0.5, 0.5)), "blue");
	});

	// Halfway through a 1 s transition, which pixel shows which clip.
	const halfway = {
		fade: { "0.5,0.5": "purple" },
		"dip-black": { "0.5,0.5": "black" },
		"dip-white": { "0.5,0.5": "white" },
		"slide-left": { "0.1,0.5": "red", "0.9,0.5": "blue" },
		"slide-right": { "0.1,0.5": "blue", "0.9,0.5": "red" },
		"slide-up": { "0.5,0.1": "red", "0.5,0.9": "blue" },
		"slide-down": { "0.5,0.1": "blue", "0.5,0.9": "red" },
		"wipe-left": { "0.1,0.5": "red", "0.9,0.5": "blue" },
		"wipe-right": { "0.1,0.5": "blue", "0.9,0.5": "red" },
		"wipe-up": { "0.5,0.1": "red", "0.5,0.9": "blue" },
		"wipe-down": { "0.5,0.1": "blue", "0.5,0.9": "red" },
		"circle-open": { "0.5,0.5": "blue", "0.03,0.03": "red" },
		"circle-close": { "0.5,0.5": "red", "0.03,0.03": "blue" },
		clock: { "0.8,0.5": "blue", "0.2,0.5": "red" },
	};

	await step("every transition renders, and the checkable ones look right", async () => {
		const { items: transitions } = await callTool("find_effects", { kind: "transition", limit: 300 });
		const wrong = [];
		for (const { type } of transitions) {
			await callTool("set_transition", { elementId: blue.id, type, duration: 1 });
			const picture = await frame(3.5, `transition-${type}`);
			for (const [point, expected] of Object.entries(halfway[type] ?? {})) {
				const actual = kind(picture.at(...point.split(",").map(Number)));
				if (actual !== expected) wrong.push(`${type} at ${point}: ${actual}, expected ${expected}`);
			}
			// Before the cut nothing changes, and afterwards the new clip is clean.
			const before = kind((await frame(2.9)).at(0.5, 0.5));
			const after = kind((await frame(4.2)).at(0.5, 0.5));
			if (before !== "red" || after !== "blue") wrong.push(`${type}: ${before} before, ${after} after`);
		}
		assert.ok(transitions.length >= 20, `only ${transitions.length}`);
		assert.deepEqual(wrong, []);
	});

	await step("fade in at the start and fade out at the end", async () => {
		await callTool("set_transition", { elementId: blue.id, type: "none" });
		await callTool("set_transition", { elementId: red.id, type: "fade", duration: 1 });
		await callTool("set_transition", { elementId: blue.id, type: "fade", duration: 1, edge: "out" });
		assert.equal(kind((await frame(0)).at(0.5, 0.5)), "black");
		const [r] = (await frame(0.5)).at(0.5, 0.5);
		assert.ok(r > 80 && r < 180, `half faded in: ${r}`);
		assert.equal(kind((await frame(5.96)).at(0.5, 0.5)), "black");
		await callTool("set_transition", { elementId: red.id, type: "none" });
		await callTool("set_transition", { elementId: blue.id, type: "none", edge: "out" });
	});

	await step("apply to all cuts, undo, and splitting adds no transition", async () => {
		assert.deepEqual(await callTool("set_all_transitions", { type: "fade", duration: 1 }), { cuts: 1 });
		const clips = async () => (await callTool("get_timeline")).tracks.flatMap((track) => track.clips);
		assert.equal((await clips()).find((clip) => clip.id === blue.id).transitionIn.type, "fade");
		await callTool("undo");
		assert.equal((await clips()).find((clip) => clip.id === blue.id).transitionIn, undefined);
		await callTool("redo");
		const { right } = await callTool("split_clip", { elementId: blue.id, time: 4.5 });
		assert.equal(right.transitionIn, undefined);
		await callTool("undo");
		await assert.rejects(callTool("set_transition", { elementId: blue.id, type: "nope" }), /Unknown transition/);
	});

	await step("the exported file has the transition too", async () => {
		const target = path.join(out, "transition.mp4");
		await callTool("export_video", { path: target, includeAudio: false });
		ffmpeg("-ss", "3.5", "-i", target, "-frames:v", "1", "-vf", "scale=320:180", path.join(out, "exported-mid.png"));
		const { data } = await sharp(path.join(out, "exported-mid.png")).removeAlpha().raw().toBuffer({ resolveWithObject: true });
		const centre = (90 * 320 + 160) * 3;
		assert.equal(kind([data[centre], data[centre + 1], data[centre + 2]]), "purple");
	});

	let card;
	let plain;

	await step("every effect changes the picture", async () => {
		card = await callTool("add_clip", { mediaId: assets["card.mp4"] });
		const time = card.start + 1.07;
		plain = await frame(time, "effect-none");
		const { items: effects } = await callTool("find_effects", { limit: 300 });
		const unchanged = [];
		// The test card has pure colours only, no skin tone to replace.
		const forCard = { "isf-color-replacement": { mask_color: "#ff0000", target_color: "#0000ff" } };
		for (const { type, sample, layerOnly } of effects) {
			// The 3D camera has nothing to do on a clip; e2e-pro looks at it.
			if (layerOnly) continue;
			// There is no skin on the card, so this one rightly leaves it alone; shader-lab.mjs checks it on skin.
			if (type === "smooth-skin") continue;
			// Grading tools do nothing until you move them, so they show their sample look.
			await callTool("add_effect", { elementId: card.id, effect: type, params: forCard[type] ?? sample });
			const delta = difference(plain, await frame(time, `effect-${type}`));
			// Clean-up filters change little on a clean test picture, and hiding covers only a part.
			const needs = ["denoise", "despeckle", "unsharp", "chroma-key", "film-grain-pro", "luma-key", "hide-area"].includes(type) ? 0.05 : 0.6;
			if (delta < needs) unchanged.push(`${type} (${delta.toFixed(2)})`);
			await callTool("undo");
		}
		assert.ok(effects.length >= 55, `only ${effects.length}`);
		assert.deepEqual(unchanged, []);
		assert.ok(difference(plain, await frame(time)) < 0.1, "undo did not restore the picture");
	});

	await step("effects stack, and black and white really is", async () => {
		await callTool("add_effect", { elementId: card.id, effect: "invert" });
		await callTool("add_effect", { elementId: card.id, effect: "black-white" });
		const picture = await frame(card.start + 1.07);
		for (const point of [[0.2, 0.3], [0.5, 0.5], [0.8, 0.7]]) {
			const [r, g, b] = picture.at(...point);
			assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 4, `coloured: ${r},${g},${b}`);
		}
		await callTool("undo");
		await callTool("undo");
	});

	await step("an effect layer covers only its stretch of time", async () => {
		const layer = await callTool("add_effect_layer", { effect: "invert", start: card.start, duration: 1.5 });
		assert.equal(layer.effectType, "invert");
		assert.ok(difference(plain, await frame(card.start + 1.07, "effect-layer")) > 30);
		const [r] = (await frame(1)).at(0.5, 0.5);
		assert.equal(kind((await frame(1)).at(0.5, 0.5)), "red", `outside the layer: ${r}`);
		await callTool("undo");
		await assert.rejects(callTool("add_effect_layer", { effect: "vhs", start: 0, params: { intensity: 900 } }), /from 0 to 100/);
	});

	await step("titles can fade in", async () => {
		const title = await callTool("add_text", { text: "TITLE", start: 1, duration: 1.5, fontSize: 30 });
		await callTool("set_transition", { elementId: title.id, type: "fade", duration: 0.5 });
		const start = await frame(1, "title-start");
		const middle = difference(start, await frame(1.25, "title-half"));
		const full = difference(start, await frame(2, "title-full"));
		assert.ok(full > 1, `title never appeared (${full.toFixed(2)})`);
		assert.ok(middle > full * 0.2 && middle < full * 0.8, `half way: ${middle.toFixed(2)} of ${full.toFixed(2)}`);
		await callTool("delete_clips", { elementIds: [title.id] });
	});

	await step("the Transitions and Effects tabs work by hand", async () => {
		await window.getByRole("tablist", { name: "Library" }).getByRole("tab", { name: "Transitions", exact: true }).click();
		await callTool("set_playhead", { time: 3 });
		await window.getByTestId("transition-slide-left").click();
		const timeline = await callTool("get_timeline");
		const applied = timeline.tracks.flatMap((track) => track.clips).filter((clip) => clip.transitionIn?.type === "slide-left");
		assert.equal(applied.length, 1);
		assert.ok((await window.getByTestId("transition-in").count()) >= 1, "no marker on the timeline");
		await window.getByTestId("transition-slide-left").hover();
		await window.waitForTimeout(500);
		await window.screenshot({ path: path.join(out, "tab-transitions.png") });
		await window.getByRole("tablist", { name: "Library" }).getByRole("tab", { name: "Effects", exact: true }).click();
		await window.waitForTimeout(900);
		await window.screenshot({ path: path.join(out, "tab-effects.png") });
	});
} finally {
	await app.close().catch(() => {});
}

console.log(`\nconsole errors (${problems.length}):`);
for (const problem of [...new Set(problems)].slice(0, 10)) console.log("  " + problem.slice(0, 400));
if (problems.some((problem) => problem.includes("Effect shader"))) process.exitCode = 1;
console.log(`${results.filter((line) => line.startsWith("PASS")).length}/${results.length} steps passed. Output: ${out}`);
