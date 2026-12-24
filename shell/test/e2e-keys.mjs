// Presses the real shortcuts and drags clips in the real app, then reads the
// timeline back through the agent tools.
//
//   node test/e2e-keys.mjs [--packaged "<path to AS TIMELINE.exe>"]

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";

const shellRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const work = process.env.AS_TIMELINE_E2E_DIR ?? path.resolve(shellRoot, "../../.cache/e2e-keys");
const dataDir = path.join(work, "data");
const out = path.join(work, "out");
const fixtures = path.join(work, "fixtures");
rmSync(work, { recursive: true, force: true });
for (const dir of [dataDir, out, fixtures]) mkdirSync(dir, { recursive: true });

const ffmpeg = (...args) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args]);
const media = (name) => path.join(fixtures, name);
ffmpeg("-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000", "-t", "8", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", media("clip-a.mp4"));
ffmpeg("-f", "lavfi", "-i", "smptehdbars=size=640x360:rate=30", "-t", "4", "-c:v", "libx264", "-pix_fmt", "yuv420p", media("clip-b.mp4"));
ffmpeg("-f", "lavfi", "-i", "sine=frequency=220:sample_rate=48000", "-t", "2", media("beep.wav"));

process.env.AS_TIMELINE_DATA = dataDir;
process.env.AS_TIMELINE_NO_LAUNCH = "1";
const { callTool } = await import("../agent/client.mjs");

const packagedAt = process.argv.indexOf("--packaged");
const executablePath = packagedAt >= 0 ? process.argv[packagedAt + 1] : createRequire(import.meta.url)("electron");
const env = { ...process.env, AS_TIMELINE_NO_FOCUS: "1" };
delete env.ELECTRON_RUN_AS_NODE;
// Off the screen, and still drawing there, so a test never lands on top of anything.
const flags = ["--mute-audio", "--disable-features=CalculateNativeWinOcclusion", "--disable-backgrounding-occluded-windows"];
const app = await _electron.launch({ executablePath, args: packagedAt >= 0 ? flags : [...flags, shellRoot], env });
await app.firstWindow();
await app.evaluate(({ BrowserWindow }) => {
	for (const item of BrowserWindow.getAllWindows()) {
		item.setSkipTaskbar(true);
		item.setPosition(-5000, 100);
	}
});

/** Never leave a test window on the screen: force it shut if it won't close. */
async function shut(instance) {
	const timer = setTimeout(() => instance.process().kill(), 15_000);
	await instance.close().catch(() => {});
	clearTimeout(timer);
}

const problems = [];
let failed = false;
async function step(name, run) {
	try {
		await run();
		console.log(`PASS ${name}`);
	} catch (error) {
		failed = true;
		console.log(`FAIL ${name}: ${error.message.split("\n").slice(0, 4).join(" | ")}`);
	}
}

try {
	const window = await app.firstWindow();
	window.on("console", (message) => message.type() === "error" && problems.push(message.text()));
	window.on("pageerror", (error) => problems.push(String(error)));
	const shot = (name) => window.screenshot({ path: path.join(out, `${name}.png`) });
	const press = async (key) => {
		await window.keyboard.press(key);
		await window.waitForTimeout(250);
	};

	const timeline = () => callTool("get_timeline");
	const round = (value) => Math.round(value * 10) / 10;
	const spans = (result, pick) => result.tracks.filter(pick).flatMap((track) => track.clips).sort((a, b) => a.start - b.start);
	let mainId;
	const mainClips = async () => spans(await timeline(), (track) => track.id === mainId);
	const main = async () => (await mainClips()).map((clip) => [round(clip.start), round(clip.end)]);
	const titles = async () => spans(await timeline(), (track) => track.type === "text").map((clip) => [round(clip.start), round(clip.end)]);
	const playhead = async () => round((await timeline()).playhead);
	const seek = (time) => callTool("set_playhead", { time });
	const clipBox = async (id) => window.locator(`[data-element-id="${id}"]`).boundingBox();
	const deselect = () => press("Escape");

	let clipB;
	await window.waitForSelector("text=All projects", { timeout: 60_000 });

	await step("an install from before gets the new keys", async () => {
		await window.evaluate(() =>
			localStorage.setItem("opencut-keybindings", JSON.stringify({ state: { keybindings: { s: "split", q: "split-left", w: "split-right", space: "toggle-play", escape: "cancel-interaction", "ctrl+z": "undo", "ctrl+shift+z": "redo", delete: "delete-selected", "ctrl+v": "paste-copied", n: "toggle-snapping" }, isCustomized: false }, version: 7 })),
		);
		await window.reload();
		await window.waitForSelector("text=All projects", { timeout: 60_000 });
		await callTool("create_project", { name: "Keys", width: 640, height: 360, fps: 30 });
		const { imported } = await callTool("import_media", { paths: [media("clip-a.mp4"), media("clip-b.mp4")] });
		const a = await callTool("add_clip", { mediaId: imported.find((x) => x.name === "clip-a.mp4").mediaId });
		clipB = await callTool("add_clip", { mediaId: imported.find((x) => x.name === "clip-b.mp4").mediaId });
		mainId = a.trackId;
		await callTool("add_text", { text: "TITLE", start: 2, duration: 3 });
		await window.waitForTimeout(500);
		await deselect();
		const stored = await window.evaluate(() => JSON.parse(localStorage.getItem("opencut-keybindings")));
		assert.equal(stored.version, 11);
		assert.equal(stored.state.keybindings["alt+s"], "open-script");
		assert.equal(stored.state.keybindings["ctrl+b"], "split");
		// The whole edit in view: clips far off screen are not on the page at all.
		await press("Shift+Z");
		await window.waitForTimeout(500);
	});

	await step("Ctrl+B splits the main clip at the playhead, undo and redo work", async () => {
		await seek(3);
		await press("Control+b");
		assert.deepEqual(await main(), [[0, 3], [3, 8], [8, 12]]);
		assert.deepEqual(await titles(), [[2, 5]]);
		await press("Control+z");
		assert.deepEqual(await main(), [[0, 8], [8, 12]]);
		await press("Control+Shift+Z");
		assert.deepEqual(await main(), [[0, 3], [3, 8], [8, 12]]);
	});

	await step("a selection somewhere else does not stop Ctrl+B", async () => {
		await window.locator(`[data-element-id="${clipB.id}"] button`).first().click();
		await seek(6);
		await press("Control+b");
		assert.deepEqual(await main(), [[0, 3], [3, 6], [6, 8], [8, 12]]);
		await press("Control+z");
		await deselect();
	});

	await step("Q deletes left of the playhead and closes the gap, redo too", async () => {
		await seek(1);
		await press("q");
		assert.deepEqual(await main(), [[0, 2], [2, 7], [7, 11]]);
		assert.equal(await playhead(), 0);
		await press("Control+z");
		assert.deepEqual(await main(), [[0, 3], [3, 8], [8, 12]]);
		await press("Control+Shift+Z");
		assert.deepEqual(await main(), [[0, 2], [2, 7], [7, 11]]);
		await deselect();
	});

	await step("W deletes right of the playhead and closes the gap", async () => {
		await seek(1);
		await press("w");
		assert.deepEqual(await main(), [[0, 1], [1, 6], [6, 10]]);
		await deselect();
	});

	await step("up and down jump between cuts", async () => {
		await seek(3);
		await press("ArrowDown");
		assert.equal(await playhead(), 5);
		await press("ArrowUp");
		assert.equal(await playhead(), 2);
	});

	await step("Shift+Delete removes a clip and closes the gap", async () => {
		const middle = (await mainClips())[1];
		await window.locator(`[data-element-id="${middle.id}"] button`).first().click();
		await press("Shift+Delete");
		assert.deepEqual(await main(), [[0, 1], [1, 5]]);
	});

	await step("Ctrl+X and Ctrl+V move a clip to the playhead", async () => {
		const last = (await mainClips())[1];
		await window.locator(`[data-element-id="${last.id}"] button`).first().click();
		await press("Control+x");
		assert.deepEqual(await main(), [[0, 1]]);
		await press("End");
		await press("Control+v");
		const clips = (await timeline()).tracks.flatMap((track) => track.clips).filter((clip) => clip.type === "video");
		assert.equal(clips.length, 2);
		await press("Control+z");
		await press("Control+z");
		assert.deepEqual(await main(), [[0, 1], [1, 5]]);
		await deselect();
	});

	await step("trim and drag a clip with the mouse", async () => {
		const [first, second] = await mainClips();
		await window.locator(`[data-element-id="${second.id}"] button`).first().click();
		const box = await clipBox(second.id);
		const handle = await window.getByRole("button", { name: "Right resize handle" }).or(window.getByLabel("Right resize handle")).first().boundingBox();
		await window.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
		await window.mouse.down();
		await window.mouse.move(box.x + box.width / 2, handle.y + handle.height / 2, { steps: 12 });
		await window.mouse.up();
		await window.waitForTimeout(300);
		const [, trimmed] = await mainClips();
		assert.ok(trimmed.end - trimmed.start < 3, `trimmed to ${trimmed.end - trimmed.start}s`);
		await press("Control+z");

		const from = await clipBox(second.id);
		await window.mouse.move(from.x + 20, from.y + from.height / 2);
		await window.mouse.down();
		await window.mouse.move(from.x + 20 + from.width, from.y + from.height / 2, { steps: 15 });
		await window.mouse.up();
		await window.waitForTimeout(300);
		const moved = (await mainClips()).find((clip) => clip.id === second.id);
		assert.ok(moved && moved.start > second.start + 1, `moved to ${moved?.start}`);
		await press("Control+z");
		assert.deepEqual(await main(), [[0, 1], [1, 5]]);
		assert.equal(first.start, 0);
		await deselect();
	});

	await step("zoom keys change the timeline and Shift+Z fits it", async () => {
		const [first] = await mainClips();
		// Zoom keeps the playhead in place, so stand on the clip being measured.
		await seek(first.start + 0.5);
		const settled = () => window.waitForTimeout(500);
		await press("Shift+Z");
		await settled();
		const fitted = (await clipBox(first.id)).width;
		await press("Control+=");
		await press("Control+=");
		await settled();
		const zoomed = (await clipBox(first.id)).width;
		assert.ok(zoomed > fitted * 1.5, `${fitted} -> ${zoomed}`);
		await press("Shift+Z");
		await settled();
		const back = (await clipBox(first.id)).width;
		assert.ok(Math.abs(back - fitted) < 2, `fit gives ${back}, then ${fitted}`);
		await press("Control+-");
		assert.ok(back < zoomed, `fit ${back} after ${zoomed}`);
		await press("Shift+Z");
	});

	await step("marker, snapping, ripple and save keys", async () => {
		await seek(2);
		await press("m");
		assert.equal(await window.getByLabel("Remove marker").count(), 1);
		await press("m");
		assert.equal(await window.getByLabel("Add marker").count(), 1);
		await press("n");
		await window.waitForSelector("text=Snapping off");
		await press("n");
		await press("p");
		await window.waitForSelector("text=Ripple editing on");
		await press("p");
		await press("Control+s");
		await window.waitForSelector("text=Project saved");
	});

	await step("? opens the shortcut list and search narrows it", async () => {
		await press("Shift+?");
		const dialog = window.getByRole("dialog");
		await dialog.waitFor();
		await shot("shortcuts");
		await dialog.getByLabel("Search shortcuts").fill("split");
		assert.ok((await dialog.getByText("Split at playhead").count()) === 1);
		assert.equal(await dialog.getByText("Export video").count(), 0);
		await press("Escape");
		await dialog.waitFor({ state: "detached" });
	});

	await step("rebinding a key works and Reset puts it back", async () => {
		await press("Control+/");
		const dialog = window.getByRole("dialog");
		await dialog.getByRole("button", { name: /^Split at playhead/ }).click();
		await window.keyboard.press("g");
		await dialog.getByRole("button", { name: "Split at playhead G" }).waitFor();
		await dialog.getByRole("button", { name: "Reset to default" }).click();
		await dialog.getByRole("button", { name: /Split at playhead Ctrl\s*B/ }).waitFor();
		await press("Escape");
	});

	await step("Ctrl+E opens export", async () => {
		await press("Control+e");
		await window.getByRole("button", { name: "Export", exact: true }).nth(1).waitFor();
		await shot("export");
		await press("Escape");
	});

	await step("Ctrl+I imports a file", async () => {
		const chooser = window.waitForEvent("filechooser", { timeout: 5000 });
		await window.keyboard.press("Control+i");
		await (await chooser).setFiles(media("beep.wav"));
		await window.waitForSelector("text=beep.wav");
	});

	await step("F toggles full screen preview", async () => {
		await press("f");
		await window.waitForFunction(() => document.fullscreenElement !== null, null, { timeout: 4000 });
		await press("f");
		await window.waitForFunction(() => document.fullscreenElement === null, null, { timeout: 4000 });
	});

	await step("Alt+1, 2 and 3 change the workspace and keep your place", async () => {
		const rulerInk = () =>
			window.locator('[aria-label="Timeline ruler"] canvas').evaluate((canvas) => {
				if (canvas.width === 0 || canvas.height === 0) return 0;
				const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
				let lit = 0;
				for (let i = 3; i < data.length; i += 4) if (data[i] > 30) lit++;
				return lit;
			});
		await seek(2.5);
		for (const [key, name] of [["Alt+2", "Color"], ["Alt+3", "Audio"], ["Alt+1", "Edit"]]) {
			await press(key);
			await window.waitForTimeout(700);
			assert.equal(await window.getByRole("tab", { name, exact: true }).first().getAttribute("aria-selected"), "true", name);
			assert.ok(Math.abs((await playhead()) - 2.5) < 0.05, `${name}: the playhead moved to ${await playhead()}`);
			assert.ok((await rulerInk()) > 100, `${name}: the ruler is empty`);
		}
	});

	await step("the title bar says when an edit is saved", async () => {
		const state = window.getByTestId("save-state");
		await seek(1);
		await press("m");
		await state.getByText("Saved", { exact: true }).waitFor({ timeout: 10_000 });
		await press("Control+z");
		await state.getByText("Saving…").waitFor({ timeout: 3000 });
		await state.getByText("Saved", { exact: true }).waitFor({ timeout: 10_000 });
	});

	await step("arrows belong to a slider reached with Tab, and to the playhead after a click", async () => {
		await seek(2);
		await window.getByRole("tablist", { name: "Library" }).getByRole("tab", { name: "Transitions", exact: true }).click();
		const slider = window.getByRole("slider", { name: "Transition length" });
		const length = async () => Number(await slider.getAttribute("aria-valuenow"));
		const before = await length();
		await window.getByRole("tablist", { name: "Where" }).getByRole("tab", { selected: true }).focus();
		await press("Tab");
		await press("ArrowRight");
		assert.ok(Math.abs((await length()) - before - 0.1) < 0.001, `the length went from ${before} to ${await length()}`);
		assert.ok(Math.abs((await playhead()) - 2) < 0.001, "the playhead stays");
		await slider.click();
		const clicked = await length();
		await press("ArrowRight");
		assert.equal(await length(), clicked, "the slider stays");
		const { playhead: now } = await timeline();
		assert.ok(now > 2.01 && now < 2.1, `the playhead goes on by a frame, not to ${now}`);
	});

	await step("the ruler follows the theme button", async () => {
		const colors = () =>
			window.locator('[aria-label="Timeline ruler"] canvas').evaluate((canvas) => {
				const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
				let at = 3;
				for (let i = 3; i < data.length; i += 4) if (data[i] > data[at]) at = i;
				return { drawn: data[at - 3], wanted: Number(getComputedStyle(canvas).color.match(/\d+/)[0]) };
			});
		for (let i = 0; i < 2; i++) {
			const before = await colors();
			await window.getByRole("button", { name: /Switch to (dark|light) mode/ }).first().click();
			await window.waitForTimeout(500);
			const now = await colors();
			assert.ok(Math.abs(now.wanted - before.wanted) > 30, "the theme did not change");
			assert.ok(Math.abs(now.drawn - now.wanted) < 8, `drawn in ${now.drawn}, the theme says ${now.wanted}`);
		}
	});

	await step("the frame on the canvas is there exactly while a clip is selected", async () => {
		const corners = window.locator('button[style*="-resize"]');
		const width = async () => {
			const boxes = await corners.evaluateAll((all) => all.map((corner) => corner.getBoundingClientRect().x));
			return Math.max(...boxes) - Math.min(...boxes);
		};
		const [clip] = await mainClips();
		await seek(clip.start + 0.3);
		for (let i = 0; i < 3; i++) {
			await deselect();
			assert.equal(await corners.count(), 0, "a frame around nothing");
			await window.locator(`[data-element-id="${clip.id}"] button`).first().click();
			await window.waitForTimeout(250);
			assert.ok((await corners.count()) > 0, "no frame around the selected clip");
		}
		const before = await width();
		await callTool("update_clip", { elementId: clip.id, scale: 0.5 });
		await window.waitForTimeout(250);
		assert.ok(Math.abs((await width()) / before - 0.5) < 0.05, "the frame does not follow a change");
		await press("Control+z");
		assert.ok(Math.abs((await width()) / before - 1) < 0.05, "the frame does not follow undo");
	});

	await step("the audio button says what it will do now", async () => {
		const button = (label) => window.getByRole("button", { name: label, exact: true });
		const clip = (await mainClips()).find(({ name }) => name.includes("clip-a"));
		await window.locator(`[data-element-id="${clip.id}"] button`).first().click();
		for (let i = 0; i < 2; i++) {
			await button("Extract audio").click({ timeout: 3000 });
			await button("Recover audio").waitFor({ timeout: 3000 });
			await press("Control+z");
		}
		await button("Extract audio").waitFor({ timeout: 3000 });
	});

	await step("tooltips and the right-click menu show keys", async () => {
		await window.getByLabel("Split at playhead").hover();
		await window.getByRole("tooltip").getByText("Ctrl+B").waitFor();
		await shot("tooltip");
		const [first] = await mainClips();
		await window.locator(`[data-element-id="${first.id}"]`).click({ button: "right" });
		await window.getByRole("menuitem", { name: /Delete and close the gap/ }).waitFor();
		await shot("menu");
		await press("Escape");
	});
} finally {
	await shut(app);
}

console.log(`console errors: ${problems.length}${problems.length ? `\n${problems.slice(0, 8).join("\n")}` : ""}`);
process.exitCode = failed ? 1 : 0;
