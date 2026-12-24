// End-to-end check: launches the real app and edits a video using only the agent
// tools, then verifies the exported file with ffprobe.
//
//   node test/e2e.mjs            (needs ffmpeg and a built web bundle)
//   node test/e2e.mjs --packaged "<path to AS TIMELINE.exe>"

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";

const shellRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const work = process.env.AS_TIMELINE_E2E_DIR ?? path.resolve(shellRoot, "../../.cache/e2e");
const dataDir = path.join(work, "data");
const out = path.join(work, "out");
const fixtures = path.join(work, "fixtures");

rmSync(work, { recursive: true, force: true });
for (const dir of [dataDir, out, fixtures]) mkdirSync(dir, { recursive: true });

const ffmpeg = (...args) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args]);
const media = (name) => path.join(fixtures, name);
ffmpeg("-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000", "-t", "8", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", media("clip-a.mp4"));
ffmpeg("-f", "lavfi", "-i", "smptehdbars=size=1280x720:rate=30", "-t", "4", "-c:v", "libx264", "-pix_fmt", "yuv420p", media("clip-b.mp4"));
ffmpeg("-f", "lavfi", "-i", "sine=frequency=220:sample_rate=48000", "-t", "6", media("music.wav"));

process.env.AS_TIMELINE_DATA = dataDir;
process.env.AS_TIMELINE_NO_LAUNCH = "1";
const { callTool } = await import("../agent/client.mjs");

const packagedAt = process.argv.indexOf("--packaged");
const executablePath =
	packagedAt >= 0 ? process.argv[packagedAt + 1] : createRequire(import.meta.url)("electron");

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

const problems = [];
const remote = [];
const results = [];
let failed = false;

async function step(name, run) {
	const started = Date.now();
	try {
		await run();
		results.push(`PASS ${name} (${Date.now() - started}ms)`);
	} catch (error) {
		failed = true;
		results.push(`FAIL ${name}: ${error.message}`);
	}
	console.log(results.at(-1));
}

try {
	const window = await app.firstWindow();
	window.on("console", (message) => message.type() === "error" && problems.push(message.text()));
	window.on("pageerror", (error) => problems.push(String(error)));
	window.on("request", (request) => /^(https?|wss?):/.test(request.url()) && remote.push(request.url()));
	const shot = (name) => window.screenshot({ path: path.join(out, `${name}.png`) });

	let projectId;
	let clipA;
	let clipB;
	const assets = {};

	await step("app opens on the projects screen", async () => {
		await window.waitForSelector("text=All projects", { timeout: 60_000 });
		assert.equal(await window.title(), "AS: TIMELINE");
		await shot("01-projects");
	});

	await step("status reports no project", async () => {
		const status = await callTool("get_status");
		assert.equal(status.openProject, null);
		assert.ok(Object.values(status.effects).flat().includes("blur"));
	});

	await step("create_project opens the editor", async () => {
		const timeline = await callTool("create_project", { name: "Agent test", width: 1280, height: 720, fps: 30 });
		projectId = timeline.project.id;
		assert.deepEqual([timeline.project.width, timeline.project.height, timeline.project.fps], [1280, 720, 30]);
	});

	await step("import_media reads video and audio from disk", async () => {
		const { imported } = await callTool("import_media", {
			paths: [media("clip-a.mp4"), media("clip-b.mp4"), media("music.wav")],
		});
		for (const asset of imported) assets[asset.name] = asset;
		assert.equal(imported.length, 3);
		assert.ok(Math.abs(assets["clip-a.mp4"].duration - 8) < 0.2);
	});

	await step("add_clip appends to the main track", async () => {
		clipA = await callTool("add_clip", { mediaId: assets["clip-a.mp4"].mediaId });
		clipB = await callTool("add_clip", { mediaId: assets["clip-b.mp4"].mediaId });
		await callTool("add_clip", { mediaId: assets["music.wav"].mediaId, duration: 6 });
		assert.equal(clipA.start, 0);
		assert.ok(Math.abs(clipB.start - clipA.end) < 0.05, `second clip at ${clipB.start}`);
		assert.equal(clipB.trackId, clipA.trackId);
	});

	await step("split_clip, delete_clips and update_clip", async () => {
		const { right } = await callTool("split_clip", { elementId: clipA.id, time: 3 });
		await callTool("delete_clips", { elementIds: [right.id] });
		const moved = await callTool("update_clip", { elementId: clipB.id, start: 3 });
		assert.ok(Math.abs(moved.start - 3) < 0.05, `moved to ${moved.start}`);
		const fast = await callTool("update_clip", { elementId: clipB.id, speed: 2 });
		assert.ok(Math.abs(fast.duration - 2) < 0.1, `2x duration ${fast.duration}`);
		const trimmed = await callTool("update_clip", { elementId: clipA.id, sourceStart: 1, duration: 2 });
		assert.equal(trimmed.sourceStart, 1);
		assert.equal(trimmed.duration, 2);
		await callTool("update_clip", { elementId: clipB.id, start: 2 });
	});

	await step("titles, captions and effects", async () => {
		const title = await callTool("add_text", { text: "MADE BY AN AGENT", start: 0, duration: 2, fontSize: 12, color: "#ffffff", backgroundColor: "#0a66c2", y: -200 });
		assert.equal(title.type, "text");
		const captions = await callTool("add_captions", { cues: [{ start: 0.5, end: 1.5, text: "first caption" }, { start: 2, end: 3.5, text: "second caption" }] });
		assert.equal(captions.count, 2);
		const blurred = await callTool("add_effect", { elementId: clipB.id, effect: "blur", params: { intensity: 25 } });
		assert.equal(blurred.effects[0].params.intensity, 25);
	});

	await step("undo and redo", async () => {
		const count = (timeline) => timeline.tracks.flatMap((track) => track.clips).length;
		const before = count(await callTool("get_timeline"));
		await callTool("add_text", { text: "temp", start: 3, duration: 0.5 });
		assert.equal(count(await callTool("undo")), before);
		assert.equal(count(await callTool("redo")), before + 1);
		await callTool("undo");
	});

	await step("capture_frame renders the edit", async () => {
		const frame = await callTool("capture_frame", { time: 1, maxWidth: 960 });
		const png = Buffer.from(frame.base64, "base64");
		assert.equal(png.subarray(1, 4).toString(), "PNG");
		assert.ok(png.length > 5000, `frame is only ${png.length} bytes`);
		writeFileSync(path.join(out, "frame.png"), png);
	});

	await step("the editor shows the agent's edit", async () => {
		await window.waitForTimeout(800);
		await shot("02-editor");
	});

	await step("export_video writes a playable file", async () => {
		const target = path.join(out, "export.mp4");
		const result = await callTool("export_video", { path: target });
		assert.equal(statSync(target).size, result.bytes);
		const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", target]));
		const video = probe.streams.find((stream) => stream.codec_type === "video");
		const audio = probe.streams.find((stream) => stream.codec_type === "audio");
		assert.deepEqual([video.width, video.height], [1280, 720]);
		assert.ok(audio, "no audio stream");
		assert.ok(Math.abs(Number(probe.format.duration) - 6) < 0.3, `duration ${probe.format.duration}`);
		ffmpeg("-ss", "1", "-i", target, "-frames:v", "1", path.join(out, "export-frame.png"));
	});

	await step("unsafe requests are refused", async () => {
		const notMedia = path.join(fixtures, "notes.txt");
		writeFileSync(notMedia, "private");
		await assert.rejects(callTool("import_media", { paths: [notMedia] }), /supported media/);
		await assert.rejects(callTool("import_media", { paths: ["\\\\server\\share\\a.mp4"] }), /Network/);
		await assert.rejects(callTool("export_video", { path: path.join(out, "export.mp4") }), /already exists/);
		await assert.rejects(callTool("export_video", { path: path.join(out, "export.exe") }), /must end in \.mp4/);
		await assert.rejects(callTool("set_playhead", { time: -1 }), /at least 0/);
		await assert.rejects(callTool("get_timeline", { eval: "1" }), /unknown property/);

		const { pipe } = JSON.parse(readFileSync(path.join(dataDir, "agent-connection.json"), "utf8"));
		const reply = await new Promise((resolve, reject) => {
			const socket = net.connect(pipe, () => socket.write(`${JSON.stringify({ id: 1, token: "0".repeat(64), tool: "get_status" })}\n`));
			socket.once("data", (data) => resolve(JSON.parse(String(data))));
			socket.once("error", reject);
		});
		assert.equal(reply.ok, false);
	});

	await step("project survives close and reopen", async () => {
		const before = await callTool("get_timeline");
		await callTool("close_project");
		const after = await callTool("open_project", { projectId });
		assert.deepEqual(
			after.tracks.map((track) => track.clips.length),
			before.tracks.map((track) => track.clips.length),
		);
		assert.equal(after.media.length, 3);
	});

	await step("agent access switch blocks and restores", async () => {
		await window.getByTestId("agent-pill").click();
		await window.getByRole("button", { name: "Agents", exact: true }).click();
		const toggle = window.getByRole("switch", { name: "Allow AI agents" });
		await toggle.click();
		await assert.rejects(callTool("get_timeline"), /turned off/);
		await toggle.click();
		await callTool("get_timeline");
		await shot("03-agent-panel");
		await window.keyboard.press("Escape");
		await window.getByRole("button", { name: "Close the chat" }).click();
	});

	await step("MCP server lists tools and edits through them", async () => {
		const { spawn } = await import("node:child_process");
		const child = spawn(process.execPath, [path.join(shellRoot, "agent/mcp-server.mjs")], { env: process.env });
		let buffer = "";
		let stderr = "";
		const waiting = new Map();
		child.stderr.on("data", (data) => (stderr += data));
		child.stdout.on("data", (data) => {
			buffer += data;
			let newline = buffer.indexOf("\n");
			while (newline >= 0) {
				const message = JSON.parse(buffer.slice(0, newline));
				buffer = buffer.slice(newline + 1);
				waiting.get(message.id)?.(message);
				newline = buffer.indexOf("\n");
			}
		});
		let nextId = 0;
		const send = (method, params) =>
			new Promise((resolve, reject) => {
				const id = ++nextId;
				const timer = setTimeout(() => reject(new Error(`no reply to ${method}: ${stderr}`)), 60_000);
				waiting.set(id, (message) => {
					clearTimeout(timer);
					resolve(message);
				});
				child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
			});
		try {
			const hello = await send("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" } });
			assert.equal(hello.result.serverInfo.name, "as-timeline");
			child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
			const listed = await send("tools/list", {});
			const { tools } = await import("../agent/manifest.mjs");
			assert.deepEqual(listed.result.tools.map((tool) => tool.name).sort(), tools.map((tool) => tool.name).sort());
			const edit = await send("tools/call", { name: "add_text", arguments: { text: "via MCP", start: 4, duration: 1 } });
			assert.ok(!edit.result.isError, edit.result.content[0].text);
			const frame = await send("tools/call", { name: "capture_frame", arguments: { time: 4.5, maxWidth: 320 } });
			assert.equal(frame.result.content[0].type, "image");
			const bad = await send("tools/call", { name: "split_clip", arguments: { elementId: "nope", time: 1 } });
			assert.equal(bad.result.isError, true);
		} finally {
			child.kill();
		}
	});

	const clips = (timeline) => timeline.tracks.flatMap((track) => track.clips);
	const clip = async (id) => clips(await callTool("get_timeline")).find((item) => item.id === id);

	await step("rejected edits change nothing and keep undo history", async () => {
		const timeline = await callTool("get_timeline");
		const textTrack = timeline.tracks.find((track) => track.type === "text");
		const marker = await callTool("add_text", { text: "marker", start: 5.2, duration: 0.5 });
		await callTool("undo");
		const before = await callTool("get_timeline");
		await assert.rejects(callTool("update_clip", { elementId: clipB.id, trackId: textTrack.id, start: 5.2, volumeDb: -20 }), /can't go on a text track/);
		await assert.rejects(callTool("add_text", { text: "x", start: 5.2, trackId: clipB.trackId }), /can't go on a video track/);
		await assert.rejects(callTool("update_clip", { elementId: clipB.id, text: "nope" }), /doesn't apply/);
		await assert.rejects(callTool("update_clip", { elementId: clipB.id, speed: 21 }), /at most 20/);
		await assert.rejects(callTool("add_effect", { elementId: clipB.id, effect: "blur", params: { intensty: 3 } }), /no parameter/);
		await assert.rejects(callTool("remove_effect", { elementId: clipB.id, effectId: "nope" }), /no effect/);
		await assert.rejects(callTool("add_captions", { cues: [{ start: 0, end: 1, text: "   " }] }), /blank/);
		assert.deepEqual((await callTool("get_timeline")).tracks, before.tracks);
		// The redo from before the failures is still there.
		assert.ok(clips(await callTool("redo")).some((item) => item.id === marker.id));
		await callTool("undo");
	});

	await step("redo restores the same effect and split ids", async () => {
		const withEffect = await callTool("add_effect", { elementId: clipA.id, effect: "blur", params: { intensity: 40 } });
		await callTool("undo");
		await callTool("redo");
		assert.deepEqual((await clip(clipA.id)).effects, withEffect.effects);
		await callTool("undo");

		const { right } = await callTool("split_clip", { elementId: clipA.id, time: 1 });
		await callTool("update_clip", { elementId: right.id, opacity: 0.5 });
		await callTool("undo");
		await callTool("undo");
		await callTool("redo");
		await callTool("redo");
		assert.equal((await clip(right.id))?.opacity, 0.5);
		await callTool("undo");
		await callTool("undo");
	});

	await step("an edit made just before closing is saved", async () => {
		const added = await callTool("add_text", { text: "last second", start: 5.2, duration: 0.5 });
		await callTool("close_project");
		const reopened = await callTool("open_project", { projectId });
		assert.ok(clips(reopened).some((item) => item.id === added.id));
	});

	await step("a chosen canvas size and frame rate stick", async () => {
		ffmpeg("-f", "lavfi", "-i", "testsrc2=size=640x360:rate=60", "-t", "2", "-c:v", "libx264", "-pix_fmt", "yuv420p", media("fast.mp4"));
		await callTool("create_project", { name: "Vertical", width: 1080, height: 1920, fps: 30 });
		const { imported } = await callTool("import_media", { paths: [media("fast.mp4")] });
		await callTool("add_clip", { mediaId: imported[0].mediaId });
		await callTool("undo");
		const { project } = await callTool("redo");
		assert.deepEqual([project.width, project.height, project.fps], [1080, 1920, 30]);
		await callTool("open_project", { projectId });
		assert.equal((await callTool("get_status")).canUndo, false, "undo history leaked between projects");
	});

	await step("a damaged file is reported, not imported", async () => {
		writeFileSync(media("broken.mp4"), "this is not a video");
		await assert.rejects(callTool("import_media", { paths: [media("broken.mp4")] }), /broken\.mp4/);
	});

	await step("a blocked navigation leaves agent access working", async () => {
		await window.evaluate(() => {
			location.href = "file:///C:/Windows/win.ini";
		});
		await window.waitForTimeout(500);
		assert.ok((await callTool("get_status")).openProject);
	});

	await step("no unexpected network traffic", async () => {
		const unexpected = remote.filter((url) => !/^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com)\//.test(url));
		assert.deepEqual(unexpected, []);
	});

	// Last, because the page object doesn't survive the crash.
	await step("the app recovers if the editor page crashes", async () => {
		await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer());
		// The page loads again by itself. How long that takes depends on the disk.
		const reloaded = async () => {
			for (let i = 0; i < 40; i++) {
				await new Promise((resolve) => setTimeout(resolve, 1500));
				const status = await callTool("get_status").catch(() => null);
				if (status) return status;
			}
			throw new Error("The page didn't come back.");
		};
		assert.equal((await reloaded()).openProject, null);
		const reopened = await callTool("open_project", { projectId });
		assert.equal(reopened.media.length, 3);
	});
} finally {
	await app.close().catch(() => {});
}

console.log(`\nconsole errors (${problems.length}):`);
for (const problem of [...new Set(problems)].slice(0, 20)) console.log("  " + problem.slice(0, 300));
console.log(`remote requests: ${remote.length}`);
console.log(`connection file removed on quit: ${!existsSync(path.join(dataDir, "agent-connection.json"))}`);
console.log(`\n${results.filter((line) => line.startsWith("PASS")).length}/${results.length} steps passed. Output: ${out}`);
process.exitCode = failed ? 1 : 0;
