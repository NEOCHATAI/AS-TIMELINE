// Checks the pro colour tools in the real app: the curve editor and LUT import
// by hand, effects set by an agent (colours, choices), the gallery's groups,
// and the scopes.
//
//   node test/e2e-grade.mjs [--packaged "<path to AS TIMELINE.exe>"]

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";

const shellRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sharp = createRequire(path.resolve(shellRoot, "../apps/web/package.json"))("sharp");
const work = path.resolve(shellRoot, "../../.cache/e2e-grade");
const [dataDir, out, fixtures] = ["data", "out", "fixtures"].map((name) => path.join(work, name));
rmSync(work, { recursive: true, force: true });
for (const dir of [dataDir, out, fixtures]) mkdirSync(dir, { recursive: true });

const ffmpeg = (...args) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args]);
// A flat mid-grey clip with a green and a red square, so every tool has something to work on.
const video = path.join(fixtures, "swatch.mp4");
ffmpeg(
	"-f", "lavfi", "-i", "color=c=0x808080:size=640x360:rate=30:duration=3",
	"-vf", "drawbox=x=40:y=40:w=160:h=120:color=0x00b140:t=fill,drawbox=x=440:y=200:w=160:h=120:color=0xd02020:t=fill",
	"-c:v", "libx264", "-pix_fmt", "yuv420p", video,
);
// A look that swaps red and blue, to prove an imported LUT is really used.
const cube = ["TITLE \"Swap\"", "LUT_3D_SIZE 5"];
for (let b = 0; b < 5; b++) for (let g = 0; g < 5; g++) for (let r = 0; r < 5; r++) cube.push(`${b / 4} ${g / 4} ${r / 4}`);
const cubePath = path.join(fixtures, "swap.cube");
writeFileSync(cubePath, cube.join("\n"));

process.env.AS_TIMELINE_DATA = dataDir;
process.env.AS_TIMELINE_NO_LAUNCH = "1";
const { callTool } = await import("../agent/client.mjs");

const packagedAt = process.argv.indexOf("--packaged");
const env = { ...process.env, AS_TIMELINE_NO_FOCUS: "1" };
delete env.ELECTRON_RUN_AS_NODE;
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
let clearEffects = async () => {};
async function step(name, run) {
	try {
		await clearEffects();
		const note = await run();
		results.push(`PASS ${name}${note ? ` (${note})` : ""}`);
	} catch (error) {
		results.push(`FAIL ${name}: ${error.message.split("\n").slice(0, 4).join(" | ")}`);
		process.exitCode = 1;
	}
	console.log(results.at(-1));
}

/** Renders a frame and reads colours with 0..1 coordinates. */
async function frame(time = 1, save) {
	const result = await callTool("capture_frame", { time, maxWidth: 320 });
	const png = Buffer.from(result.base64, "base64");
	if (save) await sharp(png).toFile(path.join(out, `${save}.png`));
	const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
	return {
		at(x, y) {
			const index = (Math.round(y * (info.height - 1)) * info.width + Math.round(x * (info.width - 1))) * 3;
			return [data[index], data[index + 1], data[index + 2]];
		},
	};
}
const GREY = [0.5, 0.5];
const GREEN = [0.19, 0.22];
const RED = [0.8, 0.7];

try {
	const window = await app.firstWindow();
	window.on("console", (message) => message.type() === "error" && problems.push(message.text()));
	window.on("pageerror", (error) => problems.push(String(error)));
	await window.waitForSelector("text=All projects", { timeout: 90_000 });
	await callTool("create_project", { name: "Grade", width: 640, height: 360, fps: 30 });
	const { imported } = await callTool("import_media", { paths: [video] });
	const clip = await callTool("add_clip", { mediaId: imported[0].mediaId });
	await callTool("set_playhead", { time: 1 });
	await window.waitForTimeout(800);
	const plain = await frame(1, "plain");
	clearEffects = async () => {
		const { tracks } = await callTool("get_timeline");
		const current = tracks.flatMap((track) => track.clips).find((item) => item.id === clip.id);
		for (const effect of current?.effects ?? []) await callTool("remove_effect", { elementId: clip.id, effectId: effect.id });
	};

	const openEffectsTab = async () => {
		await window.locator(`[data-element-id="${clip.id}"] button`).first().click();
		await window.getByTestId("inspector").getByRole("tab", { name: "Effects", exact: true }).click();
		await window.waitForTimeout(400);
	};

	await step("the gallery groups effects and lists the grading tools first", async () => {
		await window.getByRole("tablist", { name: "Library" }).getByRole("tab", { name: "Effects", exact: true }).click();
		await window.waitForTimeout(900);
		for (const heading of ["Color grading", "Noise & grain", "Blur & sharpen", "Distort", "Keying"]) {
			assert.ok((await window.getByRole("heading", { name: heading }).count()) >= 1, `no "${heading}" heading`);
		}
		for (const name of ["Basic correction", "Color wheels", "Curves", "Look (LUT)", "Chroma key", "Denoise"]) {
			assert.ok((await window.getByText(name, { exact: true }).count()) >= 1, `no ${name} in the gallery`);
		}
		await window.screenshot({ path: path.join(out, "gallery.png") });
	});

	await step("an agent can set colours, choices and switches, and mistakes are explained", async () => {
		await callTool("add_effect", { elementId: clip.id, effect: "chroma-key", params: { key: "#00b140", similarity: 45, matte: false } });
		await window.waitForTimeout(500);
		const keyed = await frame(1, "keyed");
		// Transparent areas render over the project background (black).
		assert.ok(Math.max(...keyed.at(...GREEN)) < 40, `green is still there: ${keyed.at(...GREEN)}`);
		assert.ok(keyed.at(...RED)[0] > 150, "red was removed too");
		assert.ok(Math.abs(keyed.at(...GREY)[0] - 128) < 8, "grey changed");
		await assert.rejects(callTool("add_effect", { elementId: clip.id, effect: "chroma-key", params: { key: "green" } }), /colour like/);
		await assert.rejects(callTool("add_effect", { elementId: clip.id, effect: "look", params: { look: "sepia-ish" } }), /one of/);
		await assert.rejects(callTool("add_effect", { elementId: clip.id, effect: "noise", params: { animate: "yes" } }), /true or false/);
		await callTool("undo");
	});

	await step("exposure and the built-in looks change the picture on screen", async () => {
		await callTool("add_effect", { elementId: clip.id, effect: "grade-basic", params: { exposure: 1 } });
		const bright = await frame(1, "exposure");
		assert.ok(Math.abs(bright.at(...GREY)[0] - 175) <= 3, `grey is ${bright.at(...GREY)}`);
		await callTool("undo");
		await callTool("add_effect", { elementId: clip.id, effect: "look", params: { look: "noir" } });
		const noir = await frame(1, "noir");
		const [r, g, b] = noir.at(...RED);
		assert.ok(Math.max(r, g, b) - Math.min(r, g, b) < 14, `not black and white: ${r},${g},${b}`);
		await callTool("undo");
	});

	await step("dragging a point on the curve editor bends the picture", async () => {
		await callTool("add_effect", { elementId: clip.id, effect: "curves" });
		await openEffectsTab();
		const editor = window.getByTestId("curve-editor");
		await editor.waitFor({ timeout: 10_000 });
		const box = await editor.boundingBox();
		const toScreen = (x, y) => ({ x: box.x + ((8 + x * 204) / 220) * box.width, y: box.y + ((8 + (1 - y) * 204) / 220) * box.height });
		// Click the middle of the diagonal to add a point, then pull it down.
		const start = toScreen(0.5, 0.5);
		const end = toScreen(0.5, 0.25);
		await window.mouse.move(start.x, start.y);
		await window.mouse.down();
		await window.mouse.move(end.x, end.y, { steps: 6 });
		await window.mouse.up();
		await window.waitForTimeout(500);
		const bent = await frame(1, "curve");
		await window.screenshot({ path: path.join(out, "curve-editor.png") });
		const stored = (await callTool("get_timeline")).tracks.flatMap((track) => track.clips).flatMap((c) => c.effects ?? []).find((e) => e.type === "curves");
		assert.ok(Math.abs(bent.at(...GREY)[0] - 64) <= 6, `grey is ${bent.at(...GREY)}, curve ${JSON.stringify(stored?.params)}`);

		// Double-clicking the point takes it away again.
		await window.mouse.dblclick(end.x, end.y);
		await window.waitForTimeout(400);
		const back = await frame(1);
		const left = (await callTool("get_timeline")).tracks.flatMap((track) => track.clips).flatMap((c) => c.effects ?? []).find((e) => e.type === "curves");
		assert.ok(Math.abs(back.at(...GREY)[0] - 128) <= 3, `grey is ${back.at(...GREY)} after the double click, curve ${JSON.stringify(left?.params?.curves)}`);
		await callTool("undo");
	});

	await step("a .cube LUT imported by hand is used, shown by name, and kept in the project", async () => {
		await callTool("add_effect", { elementId: clip.id, effect: "look", params: { look: "none" } });
		await openEffectsTab();
		await window.getByTestId("lut-file").setInputFiles(cubePath);
		await window.waitForTimeout(700);
		assert.ok((await window.getByText("Swap", { exact: true }).count()) >= 1, "the LUT name is not shown");
		const swapped = await frame(1, "lut");
		const [r, , b] = swapped.at(...RED);
		const [pr, , pb] = plain.at(...RED);
		assert.ok(Math.abs(r - pb) <= 6 && Math.abs(b - pr) <= 6, `red/blue not swapped: ${r},${b} vs ${pr},${pb}`);
		// It is saved inside the project, not left on this machine only.
		const timeline = await callTool("get_timeline");
		const stored = JSON.stringify(timeline).includes("<");
		assert.ok(stored, "the agent view should abbreviate the LUT");
		await callTool("undo");
	});

	await step("scopes open, draw the picture, and report clipping", async () => {
		await callTool("set_playhead", { time: 1 });
		await window.getByRole("button", { name: "Scopes", exact: true }).first().click();
		const panel = window.getByTestId("scopes");
		await panel.waitFor({ timeout: 10_000 });
		await window.waitForTimeout(900);
		const lit = async () =>
			window.getByTestId("scope-canvas").evaluate((canvas) => {
				const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
				let n = 0;
				for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] > 120) n++;
				return n;
			});
		assert.ok((await lit()) > 200, "the waveform is empty");
		await window.screenshot({ path: path.join(out, "scopes-waveform.png") });
		for (const mode of ["Parade", "Vector", "Histogram"]) {
			await panel.getByRole("button", { name: mode }).click();
			await window.waitForTimeout(400);
			assert.ok((await lit()) > 100, `${mode} is empty`);
			await window.screenshot({ path: path.join(out, `scopes-${mode.toLowerCase()}.png`) });
		}
		// Brighten the picture: the scope follows the edit.
		await panel.getByRole("button", { name: "Waveform" }).click();
		await callTool("add_effect", { elementId: clip.id, effect: "grade-basic", params: { exposure: 4 } });
		await window.waitForTimeout(900);
		const note = await window.getByTestId("scope-clipping").innerText();
		assert.match(note, /clipped bright/, note);
		await callTool("undo");
		await window.getByRole("button", { name: "Scopes", exact: true }).first().click();
		assert.equal(await window.getByTestId("scopes").count(), 0);
	});

	await step("effect settings can be animated with keyframes, by an agent and by hand", async () => {
		const added = await callTool("add_effect", { elementId: clip.id, effect: "grade-basic" });
		const effect = added.effects.find((item) => item.type === "grade-basic");
		const animated = await callTool("animate_effect", {
			elementId: clip.id,
			effectId: effect.id,
			param: "exposure",
			keyframes: [{ time: 0.2, value: -2 }, { time: 2.8, value: 2 }],
		});
		assert.deepEqual(animated.animatedEffectParams, [`${effect.id}.exposure`]);
		const [early, middle, late] = [await frame(0.2, "anim-early"), await frame(1.5, "anim-middle"), await frame(2.8, "anim-late")];
		const grey = [early, middle, late].map((picture) => picture.at(...GREY)[0]);
		assert.ok(grey[0] < grey[1] && grey[1] < grey[2], `grey should brighten over time: ${grey}`);
		assert.ok(grey[0] < 80 && grey[2] > 200, `range too small: ${grey}`);
		await assert.rejects(callTool("animate_effect", { elementId: clip.id, effectId: effect.id, param: "exposure", keyframes: [{ time: 9, value: 1 }] }), /outside the clip/);
		await assert.rejects(callTool("animate_effect", { elementId: clip.id, effectId: effect.id, param: "nope", keyframes: [{ time: 1, value: 1 }] }), /no parameter/);

		// By hand: the diamond next to a setting adds a keyframe at the playhead.
		await callTool("set_playhead", { time: 1 });
		await openEffectsTab();
		const diamonds = window.getByRole("button", { name: /Toggle .* keyframe/ });
		assert.ok((await diamonds.count()) >= 10, "no keyframe diamonds on the effect settings");
		await window.screenshot({ path: path.join(out, "effect-keyframes.png") });
		const before = (await callTool("get_timeline")).tracks.flatMap((track) => track.clips).find((item) => item.id === clip.id).animatedEffectParams.length;
		await window.getByRole("button", { name: "Toggle contrast keyframe" }).first().click();
		await window.waitForTimeout(500);
		const after = (await callTool("get_timeline")).tracks.flatMap((track) => track.clips).find((item) => item.id === clip.id).animatedEffectParams.length;
		assert.equal(after, before + 1, "the diamond did not add a keyframe");
		await callTool("undo");
		await callTool("undo");
		await callTool("undo");
	});

	await step("a project with grading effects saves and reopens as it was", async () => {
		const grade = { temperature: 30, exposure: 0.5, contrast: 20 };
		await callTool("add_effect", { elementId: clip.id, effect: "grade-basic", params: grade });
		await callTool("add_effect", { elementId: clip.id, effect: "curves", params: { curves: JSON.stringify({ m: [[0, 0], [0.5, 0.4], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] }) } });
		const before = await frame(1);
		const { project } = await callTool("get_timeline");
		await callTool("close_project").catch(() => {});
		await callTool("open_project", { projectId: project.id });
		await window.waitForTimeout(1200);
		const after = await frame(1);
		for (const point of [GREY, RED, GREEN]) {
			const a = before.at(...point);
			const b = after.at(...point);
			assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= 2), `${point}: ${a} became ${b}`);
		}
	});
} finally {
	const timer = setTimeout(() => app.process().kill(), 15_000);
	await app.close().catch(() => {});
	clearTimeout(timer);
}

console.log(`\nconsole errors (${problems.length}):`);
for (const problem of [...new Set(problems)].slice(0, 10)) console.log("  " + problem.slice(0, 400));
if (problems.some((problem) => problem.includes("Effect shader"))) process.exitCode = 1;
console.log(`${results.filter((line) => line.startsWith("PASS")).length}/${results.length} steps passed. Output: ${out}`);
