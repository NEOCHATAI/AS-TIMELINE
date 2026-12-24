// Checks that a clip on the timeline shows the frames of its own video: a file
// that changes colour every four seconds, read back from the drawn thumbnails.
//
//   node test/e2e-filmstrip.mjs [--packaged "<path to AS TIMELINE.exe>"]

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";

const shellRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const work = process.env.AS_TIMELINE_E2E_DIR ?? path.resolve(shellRoot, "../../.cache/e2e-filmstrip");
const dataDir = path.join(work, "data");
const out = path.join(work, "out");
rmSync(work, { recursive: true, force: true });
for (const dir of [dataDir, out]) mkdirSync(dir, { recursive: true });

const COLOURS = ["red", "lime", "blue", "yellow", "magenta"];
const video = path.join(work, "colours.mp4");
execFileSync("ffmpeg", [
	"-hide_banner", "-loglevel", "error", "-y",
	...COLOURS.flatMap((colour) => ["-f", "lavfi", "-i", `color=c=${colour}:size=640x360:rate=30:duration=4`]),
	"-filter_complex", `concat=n=${COLOURS.length}:v=1`,
	// One keyframe only, like many generated clips: the worst case for seeking.
	"-c:v", "libx264", "-g", "600", "-pix_fmt", "yuv420p", video,
]);

process.env.AS_TIMELINE_DATA = dataDir;
process.env.AS_TIMELINE_NO_LAUNCH = "1";
const { callTool } = await import("../agent/client.mjs");

const packagedAt = process.argv.indexOf("--packaged");
const executablePath = packagedAt >= 0 ? process.argv[packagedAt + 1] : createRequire(import.meta.url)("electron");
const env = { ...process.env, AS_TIMELINE_NO_FOCUS: "1" };
delete env.ELECTRON_RUN_AS_NODE;
// Keeps drawing when something full screen (a game) covers the test window.
const flags = ["--mute-audio", "--disable-features=CalculateNativeWinOcclusion", "--disable-backgrounding-occluded-windows"];
/** Starts the app off the screen, so a test never lands on top of anything. */
async function launch() {
	const instance = await _electron.launch({ executablePath, args: packagedAt >= 0 ? flags : [...flags, shellRoot], env });
	await instance.firstWindow();
	await instance.evaluate(({ BrowserWindow }) => {
		for (const item of BrowserWindow.getAllWindows()) {
			item.setSkipTaskbar(true);
			item.setPosition(-5000, 100);
		}
	});
	return instance;
}
let app = await launch();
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
		const note = await run();
		console.log(`PASS ${name}${note ? ` (${note})` : ""}`);
	} catch (error) {
		failed = true;
		console.log(`FAIL ${name}: ${error.message.split("\n").slice(0, 5).join(" | ")}`);
	}
}

try {
	const window = await app.firstWindow();
	window.on("console", (message) => ["error", "warning"].includes(message.type()) && /thumbnail|filmstrip/i.test(message.text()) && problems.push(message.text()));
	window.on("pageerror", (error) => problems.push(String(error)));
	await window.waitForSelector("text=All projects", { timeout: 60_000 });
	await callTool("create_project", { name: "Frames", width: 640, height: 360, fps: 30 });
	const { imported } = await callTool("import_media", { paths: [video] });
	const clip = await callTool("add_clip", { mediaId: imported[0].mediaId });

	/** Which colour the middle of each thumbnail slot shows, and which it should. */
	const read = (id, sourceStart, duration) =>
		window.evaluate(
			({ id, sourceStart, duration, colours }) => {
				const element = document.querySelector(`[data-element-id="${id}"]`);
				const strip = element.querySelector('[data-testid="filmstrip"]');
				const canvas = strip.querySelector("canvas");
				const box = strip.getBoundingClientRect();
				const left = Number.parseFloat(canvas.style.left) || 0;
				const shown = Number.parseFloat(canvas.style.width) || 0;
				const scale = canvas.width / shown;
				const pps = box.width / duration;
				const tile = box.height * (16 / 9);
				const context = canvas.getContext("2d");
				const name = ([r, g, b, a]) => {
					if (a < 200) return "empty";
					const on = [r > 128, g > 128, b > 128].map(Number).join("");
					return { 100: "red", "010": "lime", "001": "blue", 110: "yellow", 101: "magenta" }[on] ?? "other";
				};
				const slots = [];
				for (let index = Math.ceil(left / tile); (index + 1) * tile <= left + shown; index++) {
					const start = sourceStart + (index * tile) / pps;
					const end = start + tile / pps;
					// A slot that straddles a colour change may show either side of it.
					const allowed = [colours[Math.floor(start / 4 + 0.01)], colours[Math.floor(end / 4 - 0.01)]];
					const x = Math.round(((index + 0.5) * tile - left) * scale);
					const got = name(context.getImageData(x, Math.round(canvas.height * 0.7), 1, 1).data);
					slots.push({ index, got, want: allowed.includes(got) ? got : allowed.join("|") });
				}
				return slots;
			},
			{ id, sourceStart, duration, colours: COLOURS },
		);

	const settled = async (id, sourceStart, duration) => {
		const started = Date.now();
		let slots = [];
		while (Date.now() - started < 15_000) {
			slots = await read(id, sourceStart, duration);
			if (slots.length > 0 && slots.every((slot) => slot.got === slot.want)) {
				return { slots, ms: Date.now() - started };
			}
			await window.waitForTimeout(100);
		}
		throw new Error(`wrong frames: ${JSON.stringify(slots.filter((slot) => slot.got !== slot.want).slice(0, 4))} of ${slots.length}`);
	};

	await step("zoomed out, each slot shows its own moment", async () => {
		await window.keyboard.press("Shift+Z");
		await window.waitForTimeout(300);
		const { slots, ms } = await settled(clip.id, 0, 20);
		const share = await window.evaluate((id) => {
			const clipBox = document.querySelector(`[data-element-id="${id}"]`).getBoundingClientRect();
			const ruler = document.querySelector('[aria-label="Timeline ruler"]');
			let view = ruler.parentElement;
			while (view && !/auto|scroll|hidden/.test(getComputedStyle(view).overflow)) view = view.parentElement;
			return clipBox.width / view.getBoundingClientRect().width;
		}, clip.id);
		assert.ok(share > 0.8, `fit only fills ${Math.round(share * 100)}% of the timeline`);
		const colours = new Set(slots.map((slot) => slot.got));
		assert.equal(colours.size, 5, `only ${[...colours]}`);
		await window.screenshot({ path: path.join(out, "zoomed-out.png") });
		return `${slots.length} slots, ${ms}ms`;
	});

	await step("zoomed in and scrolled to the end, still right", async () => {
		for (let press = 0; press < 6; press++) await window.keyboard.press("Control+=");
		await window.waitForTimeout(400);
		await callTool("set_playhead", { time: 19.9 });
		await window.waitForTimeout(500);
		const { slots, ms } = await settled(clip.id, 0, 20);
		assert.ok(slots.some((slot) => slot.got === "magenta"), "not at the end");
		await window.screenshot({ path: path.join(out, "zoomed-in.png") });
		return `${slots.length} slots, ${ms}ms`;
	});

	// --- The mouse on the timeline ---

	/** The colour the preview is showing, read from a picture of the screen. */
	const previewColour = async () => {
		const box = await window.evaluate(() => {
			const canvas = [...document.querySelectorAll("canvas")]
				.filter((item) => !item.closest('[aria-label="Timeline"]'))
				.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
			const { x, y, width, height } = canvas.getBoundingClientRect();
			return { x: x + width / 2 - 2, y: y + height / 2 - 2, width: 4, height: 4 };
		});
		const picture = await window.screenshot({ clip: box });
		const [r, g, b] = await app.evaluate(
			({ nativeImage }, data) => {
				const [blue, green, red] = nativeImage.createFromBuffer(Buffer.from(data, "base64")).toBitmap();
				return [red, green, blue];
			},
			picture.toString("base64"),
		);
		const on = [r > 128, g > 128, b > 128].map(Number).join("");
		return { 100: "red", "010": "lime", "001": "blue", 110: "yellow", 101: "magenta" }[on] ?? "other";
	};
	const showing = async (want) => {
		const started = Date.now();
		let got = await previewColour();
		while (got !== want && Date.now() - started < 5000) {
			await window.waitForTimeout(50);
			got = await previewColour();
		}
		assert.equal(got, want, `preview shows ${got}, not ${want}`);
		return Date.now() - started;
	};

	/** Where a moment of the (unsplit) clip is on screen. */
	const at = async (time) => {
		const box = await window.locator(`[data-element-id="${clip.id}"]`).boundingBox();
		return { x: box.x + (time / 20) * box.width, y: box.y + box.height / 2 };
	};
	const rulerY = async () => {
		const box = await window.getByRole("slider", { name: "Timeline ruler" }).boundingBox();
		return box.y + box.height / 2;
	};
	const playhead = async () => (await callTool("get_timeline")).playhead;
	const near = (got, want, slack = 0.15) => assert.ok(Math.abs(got - want) < slack, `playhead at ${got}, not ${want}`);
	const skimLine = window.locator('[data-testid="skim-line"]');
	const scrolled = () =>
		window.evaluate(() => {
			let node = document.querySelector('[aria-label="Timeline ruler"]').parentElement;
			while (node && getComputedStyle(node).overflow !== "hidden") node = node.parentElement;
			return node.scrollLeft;
		});

	await step("moving the mouse shows each frame and leaves the playhead", async () => {
		await window.keyboard.press("Shift+Z");
		await callTool("set_playhead", { time: 1 });
		await window.waitForTimeout(300);
		await showing("red");
		const times = [];
		for (const [time, colour] of [[10, "blue"], [14, "yellow"], [18, "magenta"], [6, "lime"]]) {
			const { x, y } = await at(time);
			await window.mouse.move(x, y);
			times.push(await showing(colour));
		}
		// The ruler works the same as the tracks.
		await window.mouse.move((await at(10)).x, await rulerY());
		await showing("blue");
		await window.screenshot({ path: path.join(out, "hover.png") });
		assert.ok(await skimLine.isVisible(), "no hover line");
		near(await playhead(), 1, 0.02);
		await window.mouse.move(5, 5);
		await showing("red");
		assert.ok(!(await skimLine.isVisible()), "hover line left behind");
		return `slowest frame ${Math.max(...times)}ms`;
	});

	await step("every jump shows its own frame, in any order", async () => {
		// The preview used to keep the old picture after some jumps.
		const jumps = [6, 14, 2, 18, 10, 11, 6, 13, 1, 17, 9, 5];
		for (const time of jumps) {
			await callTool("set_playhead", { time });
			await showing(COLOURS[Math.floor(time / 4)]);
		}
		await callTool("set_playhead", { time: 1 });
		return `${jumps.length} jumps`;
	});

	await step("clicking a clip puts the playhead there and selects it", async () => {
		const { x, y } = await at(14);
		await window.mouse.click(x, y);
		await window.waitForTimeout(200);
		near(await playhead(), 14);
		await showing("yellow");
		// A slow click counts too, on the ruler.
		await window.mouse.move((await at(6)).x, await rulerY());
		await window.mouse.down();
		await window.waitForTimeout(700);
		await window.mouse.up();
		near(await playhead(), 6);
	});

	await step("clicking while it plays stops there", async () => {
		await window.keyboard.press("Space");
		await window.waitForTimeout(300);
		const { x, y } = await at(10);
		await window.mouse.click(x, y);
		await window.waitForTimeout(600);
		near(await playhead(), 10);
	});

	await step("zoomed in, holding a click does not move the view", async () => {
		for (let press = 0; press < 5; press++) await window.keyboard.press("Control+=");
		await callTool("set_playhead", { time: 0 });
		await window.waitForTimeout(300);
		await callTool("set_playhead", { time: 12 });
		await window.waitForTimeout(500);
		const before = await scrolled();
		assert.ok(before > 100, `not scrolled (${before})`);
		const ruler = await window.locator('[aria-label="Timeline"]').boundingBox();
		for (const x of [ruler.x + ruler.width / 2, ruler.x + ruler.width - 70]) {
			const time = await window.evaluate(
				({ id, x }) => {
					const box = document.querySelector(`[data-element-id="${id}"]`).getBoundingClientRect();
					return ((x - box.x) / box.width) * 20;
				},
				{ id: clip.id, x },
			);
			await window.mouse.move(x, await rulerY());
			await window.mouse.down();
			await window.waitForTimeout(500);
			await window.mouse.up();
			await window.waitForTimeout(200);
			assert.equal(await scrolled(), before, "the view moved by itself");
			near(await playhead(), Math.min(20, time));
		}
		// Dragging to the edge still scrolls along.
		await window.mouse.move(ruler.x + ruler.width / 2, await rulerY());
		await window.mouse.down();
		await window.mouse.move(ruler.x + ruler.width - 5, await rulerY(), { steps: 5 });
		await window.waitForTimeout(500);
		await window.mouse.up();
		assert.ok((await scrolled()) > before, "dragging to the edge did not scroll");
		await window.keyboard.press("Shift+Z");
		await window.mouse.move(5, 5);
	});

	await step("after a split, the second half starts on its own frame", async () => {
		await window.keyboard.press("Shift+Z");
		const { right } = await callTool("split_clip", { elementId: clip.id, time: 9 });
		await window.waitForTimeout(400);
		const first = await settled(clip.id, 0, 9);
		const second = await settled(right.id, 9, 11);
		assert.equal(second.slots[0].got, "blue");
		assert.ok(!first.slots.some((slot) => slot.got === "yellow"));
	});

	await step("closing right after an edit still closes, and keeps the edit", async () => {
		const count = (timeline) => timeline.tracks.flatMap((track) => track.clips).length;
		const { project } = await callTool("get_timeline");
		const before = count(await callTool("get_timeline"));
		await callTool("add_text", { text: "last second", start: 1, duration: 1 });
		// The program itself may still write to a slow disk after this. It can be opened again meanwhile.
		const closed = (await app.firstWindow()).waitForEvent("close", { timeout: 15_000 });
		// What the window's X button does.
		await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
		await closed;

		app = await launch();
		await (await app.firstWindow()).waitForSelector("text=All projects", { timeout: 60_000 });
		assert.equal(count(await callTool("open_project", { projectId: project.id })), before + 1);
	});
} finally {
	await shut(app);
}

console.log(`thumbnail errors: ${problems.length}${problems.length ? `\n${problems.slice(0, 5).join("\n")}` : ""}`);
process.exitCode = failed || problems.length ? 1 : 0;
