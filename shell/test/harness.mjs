// Shared by the newer end-to-end tests: starts the real app off-screen with its
// own data folder, and gives back the window, the agent tools and a step runner.
//
//   node test/<name>.mjs                              built bundle, from source
//   node test/<name>.mjs --packaged "<path to exe>"   a packaged build
//   AS_TIMELINE_DEV_URL=http://127.0.0.1:3111 node test/<name>.mjs
//                                                     a running `next dev` (fast)

import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";

export const shellRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const sharp = createRequire(path.resolve(shellRoot, "../apps/web/package.json"))("sharp");

export const ffmpeg = (...args) =>
	execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args.map(String)]);

/** What ffprobe says about a file. */
export const ffprobe = (...args) => execFileSync("ffprobe", ["-v", "error", ...args.map(String)], { encoding: "utf8" });

export async function start(name, { width = 1600, height = 960, switches = [] } = {}) {
	const work = path.resolve(shellRoot, `../../.cache/e2e-${name}`);
	const [dataDir, out, fixtures] = ["data", "out", "fixtures"].map((dir) => path.join(work, dir));
	rmSync(work, { recursive: true, force: true });
	for (const dir of [dataDir, out, fixtures]) mkdirSync(dir, { recursive: true });

	process.env.AS_TIMELINE_DATA = dataDir;
	process.env.AS_TIMELINE_NO_LAUNCH = "1";
	const { callTool } = await import("../agent/client.mjs");

	const problems = [];
	const packagedAt = process.argv.indexOf("--packaged");
	const env = { ...process.env, AS_TIMELINE_NO_FOCUS: "1" };
	delete env.ELECTRON_RUN_AS_NODE;
	// Off the screen, and still drawing there, so a test never lands on top of anything.
	const flags = ["--mute-audio", "--disable-features=CalculateNativeWinOcclusion", "--disable-backgrounding-occluded-windows", ...switches];
	const app = await _electron.launch({
		executablePath: packagedAt >= 0 ? process.argv[packagedAt + 1] : createRequire(import.meta.url)("electron"),
		args: packagedAt >= 0 ? flags : [...flags, shellRoot],
		env,
	});
	// The app says on stderr why a page or the graphics process stopped.
	app.process().stderr.on("data", (data) => {
		const text = String(data);
		if (/Editor page stopped|process stopped/.test(text)) problems.push(text.trim());
	});
	let isFinishing = false;
	app.process().on("exit", (code, signal) => {
		if (!isFinishing) problems.push(`The app quit by itself (code ${code}, signal ${signal}).`);
	});
	const window = await app.firstWindow();
	await app.evaluate(({ BrowserWindow }, size) => {
		for (const item of BrowserWindow.getAllWindows()) {
			item.setSkipTaskbar(true);
			item.setPosition(-6000, 100);
			item.setSize(size.width, size.height);
		}
	}, { width, height });

	// `next dev` has no socket through the app protocol; none of this exists in a build.
	const devNoise = /webpack-hmr|hydrat|original-stack|status of 500/i;
	const isDev = Boolean(process.env.AS_TIMELINE_DEV_URL) && packagedAt < 0;
	window.on("console", (message) => {
		// React says separately which component put one button inside another.
		if (isDev && message.text().includes("cannot be a descendant of")) console.log(message.text().slice(0, 2500));
		if (message.type() !== "error" || (isDev && devNoise.test(message.text()))) return;
		problems.push(message.text());
	});
	window.on("pageerror", (error) => problems.push(String(error)));
	await window.waitForSelector("[data-testid=projects-ready], text=All projects", { timeout: 120_000 }).catch(() =>
		window.waitForSelector("text=All projects", { timeout: 60_000 }),
	);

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
			console.log(`FAIL ${title}: ${String(error.message ?? error).split("\n").slice(0, 6).join(" | ").slice(0, 700)}`);
			await window.screenshot({ path: path.join(out, `fail-${count}.png`) }).catch(() => {});
		}
	}

	/** Renders one frame of the edit; `at` reads a colour with 0..1 coordinates. */
	async function frame(time, save) {
		const result = await callTool("capture_frame", { time, maxWidth: 320 });
		const png = Buffer.from(result.base64, "base64");
		if (save) await sharp(png).toFile(path.join(out, `${save}.png`));
		const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
		return {
			data,
			info,
			at(x, y) {
				const index = (Math.round(y * (info.height - 1)) * info.width + Math.round(x * (info.width - 1))) * 3;
				return [data[index], data[index + 1], data[index + 2]];
			},
		};
	}

	async function finish() {
		isFinishing = true;
		const timer = setTimeout(() => app.process().kill(), 15_000);
		await app.close().catch(() => {});
		clearTimeout(timer);
		const unique = [...new Set(problems)];
		console.log(`\nconsole errors: ${unique.length}${unique.length ? `\n  ${unique.slice(0, 8).map((text) => text.slice(0, 300)).join("\n  ")}` : ""}`);
		console.log(`${count - failed}/${count} steps passed. Output: ${out}`);
		process.exitCode = failed ? 1 : 0;
	}

	const shot = (file) => window.screenshot({ path: path.join(out, `${file}.png`) });
	return { app, window, callTool, step, frame, finish, shot, problems, out, fixtures, dataDir };
}

/** Mean absolute difference between two frames, 0..255. */
export function difference(a, b) {
	let total = 0;
	for (let index = 0; index < a.data.length; index++) total += Math.abs(a.data[index] - b.data[index]);
	return total / a.data.length;
}
