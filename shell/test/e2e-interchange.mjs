// Moves timelines out of the real app and back in: builds an edit with the agent
// tools, writes every format, reads it again and compares clips and pictures.
// Then missing media, whole project files, and the dialog itself.
//
//   AS_TIMELINE_DEV_URL=http://127.0.0.1:3111 node test/e2e-interchange.mjs

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { difference, ffmpeg, start } from "./harness.mjs";

os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
const { app, window, callTool, step, frame, finish, shot, out, fixtures } = await start("interchange");
const FPS = 30;
const FRAME = 1 / FPS;

const files = Object.fromEntries(
	["beach walk.mp4", "Skyline.mp4", "logo.png", "song.wav"].map((name) => [name, path.join(fixtures, name)]),
);
ffmpeg("-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=6", "-f", "lavfi", "-i", "sine=f=440:d=6", "-shortest", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-c:a", "aac", files["beach walk.mp4"]);
ffmpeg("-f", "lavfi", "-i", "smptebars=s=640x360:r=30:d=8", "-pix_fmt", "yuv420p", "-c:v", "libx264", files["Skyline.mp4"]);
ffmpeg("-f", "lavfi", "-i", "color=c=0xe02020:s=200x200:d=1", "-frames:v", "1", files["logo.png"]);
ffmpeg("-f", "lavfi", "-i", "sine=f=220:d=12", files["song.wav"]);

const dialog = window.getByRole("dialog", { name: "Other editors" });

/** The converters load with the dialog, and leave a hook for this test behind. */
async function connect() {
	if (await window.evaluate(() => Boolean(window.__asTimelineInterchange))) return;
	await openDialog("export");
	await window.waitForFunction(() => Boolean(window.__asTimelineInterchange));
	await window.keyboard.press("Escape");
	await dialog.waitFor({ state: "hidden" });
}

const near = (a, b, limit, what) => assert.ok(Math.abs((a ?? 0) - (b ?? 0)) <= limit, `${what}: ${a} became ${b}`);

/** What a person would notice: clips, where they sit and what they show. */
function clipsOf(timeline) {
	return timeline.tracks.flatMap(({ type, role, clips, elements }) =>
		(clips ?? elements).map((clip) => ({ track: role === "main" ? "main" : type, ...clip })),
	);
}

const TIMES = [0.5, 1.9, 2.1, 3.2, 5];
const framesNow = async (prefix) => {
	const frames = [];
	for (const time of TIMES) frames.push(await frame(time, prefix && `${prefix}-${time}`));
	return frames;
};

let before;
let beforeFrames;
let projectId;

await step("build an edit with the agent tools", async () => {
	const created = await callTool("create_project", { name: "Harbour film", width: 1280, height: 720, fps: FPS });
	projectId = created.projectId ?? created.project?.id;
	const { imported, media } = await callTool("import_media", { paths: Object.values(files) });
	const byName = Object.fromEntries((imported ?? media).map((item) => [item.name, item.mediaId ?? item.id]));
	await callTool("add_clip", { mediaId: byName["beach walk.mp4"], start: 0, duration: 2, sourceStart: 1 });
	await callTool("add_clip", { mediaId: byName["Skyline.mp4"], start: 2, duration: 2, sourceStart: 2 });
	await callTool("add_clip", { mediaId: byName["beach walk.mp4"], start: 4, duration: 2, sourceStart: 0.5 });
	await callTool("add_clip", { mediaId: byName["song.wav"], start: 0, duration: 6, sourceStart: 3 });
	const placed = clipsOf(await callTool("get_timeline"));
	const main = placed.filter(({ track }) => track === "main");
	assert.equal(main.length, 3);
	await callTool("update_clip", { elementId: main[2].elementId ?? main[2].id, speed: 2, duration: 2 });
	await callTool("set_transition", { elementId: main[1].elementId ?? main[1].id, type: "fade", duration: 0.4, edge: "in" });
	const song = placed.find(({ track }) => track === "audio");
	await callTool("update_clip", { elementId: song.elementId ?? song.id, volumeDb: -8 });
	await callTool("add_text", { text: "Harbour & sea", start: 1, duration: 2, y: -200, fontSize: 9, color: "#ffee00" });
	await callTool("add_captions", { cues: [{ start: 0.2, end: 1.5, text: "Good morning" }, { start: 3, end: 4.5, text: "Second line" }] });
	writeFileSync(path.join(out, "built.json"), JSON.stringify(await callTool("get_timeline"), null, 1));
	return `${clipsOf(await callTool("get_timeline")).length} clips`;
});

await step("load the converters into the running editor", connect);

const timelineNow = async () => clipsOf(await callTool("get_timeline"));

/** Out to a file and straight back in, on top of the open timeline. */
const passThrough = (format) =>
	window.evaluate(async (format) => {
		const hook = window.__asTimelineInterchange;
		const { filename, text, warnings } = await hook.exportOpenTimeline({ format });
		const imported = await hook.importTimeline({ files: [new File([text], filename)] });
		const summary = await hook.applyImport({ imported });
		return { filename, text, left: warnings, notes: [...imported.warnings, ...summary.warnings], offline: summary.offline.length };
	}, format);

function compareClips(want, got, { sameIds = false, fields = ["speed", "volumeDb", "opacity", "x", "y", "scaleX", "rotation", "fontSize"] } = {}) {
	assert.equal(got.length, want.length, "number of clips");
	for (const [index, clip] of want.entries()) {
		const other = got[index];
		const what = `${clip.name} at ${clip.start}s`;
		if (!sameIds) assert.notEqual(other.id, clip.id, `${what} is really a new clip`);
		assert.equal(other.type, clip.type, what);
		assert.equal(other.track, clip.track, `${what}, track`);
		assert.equal(other.mediaId, clip.mediaId, `${what}, file`);
		assert.equal(other.text, clip.text, `${what}, words`);
		near(clip.start, other.start, FRAME, `${what}, start`);
		near(clip.duration, other.duration, FRAME, `${what}, length`);
		near(clip.sourceStart, other.sourceStart, FRAME * 2, `${what}, in point`);
		for (const field of fields) near(clip[field], other[field], 0.06, `${what}, ${field}`);
		assert.equal(other.transitionIn?.type, clip.transitionIn?.type, `${what}, transition`);
		near(clip.transitionIn?.duration, other.transitionIn?.duration, FRAME, `${what}, transition length`);
	}
}

await step("note how it looks", async () => {
	await window.evaluate(async () => {
		const editor = window.__asTimelineInterchange.editor();
		for (const [seconds, note] of [[0, "Start"], [2, "The city"], [4, "Home again"]]) {
			await editor.scenes.toggleBookmark({ time: seconds * 120_000 });
			await editor.scenes.updateBookmark({ time: seconds * 120_000, updates: { note } });
		}
	});
	before = await timelineNow();
	beforeFrames = await framesNow("before");
});

for (const format of ["otio", "fcp7xml", "fcpxml"]) {
	await step(`${format}: out, back in, and undo`, async () => {
		const result = await passThrough(format);
		writeFileSync(path.join(out, result.filename), result.text);
		assert.deepEqual(result.left, [], "nothing left out on export");
		assert.deepEqual(result.notes, [], "nothing lost on import");
		assert.equal(result.offline, 0);
		compareClips(before, await timelineNow());
		const frames = await framesNow(format);
		const worst = Math.max(...frames.map((item, index) => difference(item, beforeFrames[index])));
		assert.ok(worst < 1.5, `the picture changed by ${worst.toFixed(2)} of 255`);
		const notes = await window.evaluate(() =>
			window.__asTimelineInterchange.editor().scenes.getActiveScene().bookmarks.map(({ time, note }) => [time, note]),
		);
		assert.deepEqual(notes, [[0, "Start"], [240_000, "The city"], [480_000, "Home again"]]);
		await callTool("undo");
		assert.deepEqual(await timelineNow(), before, "undo brings back the same timeline");
		return `largest picture difference ${worst.toFixed(2)}`;
	});
}

await step("EDL: cuts, dissolve and speed of the main track", async () => {
	const result = await passThrough("edl");
	writeFileSync(path.join(out, result.filename), result.text);
	const main = (clips) => clips.filter(({ track }) => track === "main");
	compareClips(main(before), main(await timelineNow()), { fields: ["speed"] });
	const frames = await framesNow("edl");
	near(difference(frames[3], beforeFrames[3]), 0, 40, "picture");
	await callTool("undo");
	assert.deepEqual(await timelineNow(), before);
	return `${result.left.length} notes: ${result.left.join(" ")}`;
});

for (const format of ["srt", "vtt"]) {
	await step(`${format}: captions join the open timeline`, async () => {
		const result = await passThrough(format);
		const captions = (clips) => clips.filter(({ name }) => /^Caption \d+$/.test(name));
		const now = await timelineNow();
		assert.equal(now.length, before.length + captions(before).length);
		const added = captions(now).slice(0, 2);
		for (const [index, clip] of captions(before).entries()) {
			assert.equal(added[index].text, clip.text);
			near(added[index].start, clip.start, 0.002, "caption start");
			near(added[index].duration, clip.duration, 0.002, "caption length");
		}
		assert.equal(result.offline, 0);
		await callTool("undo");
		assert.deepEqual(await timelineNow(), before);
	});
}

await step("chapters from the markers", async () => {
	const { text, warnings } = await window.evaluate(() => window.__asTimelineInterchange.exportOpenTimeline({ format: "chapters" }));
	assert.equal(text, "0:00 Start\n0:02 The city\n0:04 Home again\n");
	return warnings.join(" ");
});

await step("a new scene leaves the first one alone", async () => {
	const scenes = await window.evaluate(async () => {
		const hook = window.__asTimelineInterchange;
		const { filename, text } = await hook.exportOpenTimeline({ format: "otio" });
		const imported = await hook.importTimeline({ files: [new File([text], filename)] });
		await hook.applyImport({ imported, place: "new scene" });
		const names = hook.editor().scenes.getScenes().map(({ name }) => name);
		return { names, active: hook.editor().scenes.getActiveScene().name };
	});
	assert.equal(scenes.names.length, 2);
	assert.equal(scenes.active, scenes.names[1]);
	compareClips(before, await timelineNow());
	await callTool("undo");
	assert.deepEqual(await timelineNow(), before);
});

/** Save dialogs would wait for a person: answer them with a path instead. */
const answerSaveDialogs = () =>
	app.evaluate(({ dialog, session }, folder) => {
		globalThis.__saves = [];
		globalThis.__downloads = [];
		dialog.showSaveDialog = async (_window, { defaultPath }) => {
			const filePath = `${folder}/${defaultPath.split(/[\\/]/).at(-1)}`;
			globalThis.__saves.push(filePath);
			return { canceled: false, filePath };
		};
		session.defaultSession.on("will-download", (_event, item) => {
			const filePath = `${folder}/${item.getFilename()}`;
			globalThis.__downloads.push(filePath);
			item.setSavePath(filePath);
			item.once("done", () => globalThis.__saves.push(filePath));
		});
	}, out);

async function savedFile(run) {
	const count = await app.evaluate(() => globalThis.__saves.length);
	await run();
	for (let tries = 0; tries < 200; tries++) {
		const saves = await app.evaluate(() => globalThis.__saves);
		if (saves.length > count && existsSync(saves.at(-1))) return saves.at(-1);
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	throw new Error("Nothing was saved.");
}

async function openDialog(mode) {
	const menu = window.getByLabel("Project menu");
	const openFile = window.getByRole("button", { name: "Open a file" });
	await menu.or(openFile).first().waitFor();
	if (await openFile.isVisible()) await openFile.click();
	else {
		await menu.click();
		await window.getByRole("menuitem", { name: mode === "export" ? "Send to another editor…" : "Bring in a timeline…" }).click();
	}
	await dialog.waitFor();
}

await step("dialog: save for DaVinci Resolve", async () => {
	await answerSaveDialogs();
	await openDialog("export");
	await dialog.getByRole("button", { name: "Save" }).waitFor();
	await window.waitForTimeout(600);
	await shot("dialog-export");
	const file = await savedFile(() => dialog.getByRole("button", { name: "Save" }).click());
	await dialog.waitFor({ state: "hidden" });
	assert.match(file, /Harbour film\.fcpxml$/);
	assert.match(readFileSync(file, "utf8"), /<fcpxml version="1\.\d+">/);
	return `${statSync(file).size} bytes`;
});

await step("dialog: timeline and media in one zip, opened by the system's own unzip", async () => {
	await openDialog("export");
	await dialog.getByText("Premiere Pro", { exact: true }).click();
	await dialog.getByRole("switch").click();
	const file = await savedFile(() => dialog.getByRole("button", { name: "Save" }).click());
	await dialog.waitFor({ state: "hidden" });
	const folder = path.join(out, "unpacked");
	mkdirSync(folder, { recursive: true });
	const tar = process.platform === "win32" ? "C:/Windows/System32/tar.exe" : "tar";
	execFileSync(tar, ["-xf", file, "-C", folder]);
	for (const [name, original] of Object.entries(files)) {
		if (name === "logo.png") continue;
		assert.ok(readFileSync(path.join(folder, name)).equals(readFileSync(original)), `${name} is the same file`);
	}
	assert.ok(existsSync(path.join(folder, "Harbour film.xml")));
	assert.ok(!existsSync(path.join(folder, "logo.png")), "only what the timeline uses");
});

let packagePath;
await step("dialog: the whole project in one file", async () => {
	await openDialog("export");
	await dialog.getByText("AS: TIMELINE project", { exact: true }).click();
	packagePath = await savedFile(() => dialog.getByRole("button", { name: "Save" }).click());
	await dialog.waitFor({ state: "hidden" });
	assert.match(packagePath, /Harbour film\.astimeline$/);
	assert.deepEqual(await app.evaluate(() => globalThis.__downloads), [], "files go straight to disk, not through a second copy");
	return `${statSync(packagePath).size} bytes`;
});

await step("dialog: open that project file again", async () => {
	await openDialog("import");
	await window.waitForTimeout(600);
	await shot("dialog-import");
	await dialog.locator("input[type=file]").first().setInputFiles(packagePath);
	await dialog.getByRole("button", { name: "Open it" }).click({ timeout: 30_000 });
	for (let tries = 0; ; tries++) {
		const now = await callTool("get_timeline").catch(() => null);
		if (now && now.project.id !== projectId) break;
		assert.ok(tries < 200, "the copy opened");
		await window.waitForTimeout(100);
	}
	const now = await callTool("get_timeline");
	assert.equal(now.project.name, "Harbour film");
	compareClips(before, clipsOf(now), { sameIds: true });
	const frames = await framesNow("package");
	const worst = Math.max(...frames.map((item, index) => difference(item, beforeFrames[index])));
	assert.ok(worst < 0.5, `the picture changed by ${worst.toFixed(2)}`);
	return `largest picture difference ${worst.toFixed(2)}`;
});

await step("dialog: a timeline whose media is missing", async () => {
	const timelinePath = path.join(out, "Harbour film.fcpxml");
	await callTool("create_project", { name: "Other computer", width: 1920, height: 1080, fps: 24 });
	await openDialog("import");
	await dialog.locator("input[type=file]").first().setInputFiles(timelinePath);
	await dialog.getByText("3 files to find").waitFor();
	// One is found now, the others later.
	await dialog.locator("input[aria-label='Choose files']").setInputFiles([files["Skyline.mp4"]]);
	await dialog.getByText("2 files to find").waitFor();
	await window.waitForTimeout(400);
	await shot("dialog-review");
	await window.evaluate(() => document.documentElement.classList.add("dark"));
	await window.waitForTimeout(400);
	await shot("dialog-review-dark");
	await window.evaluate(() => document.documentElement.classList.remove("dark"));
	await dialog.getByRole("button", { name: "Import", exact: true }).click();
	await dialog.getByText(/2 files still missing/).waitFor({ timeout: 30_000 });
	await shot("dialog-done");
	await dialog.getByRole("button", { name: "Done" }).click();
	const now = await callTool("get_timeline");
	assert.deepEqual([now.project.width, now.project.height, now.project.fps], [1280, 720, 30], "takes the timeline's format");
	const clips = clipsOf(now);
	assert.equal(clips.length, before.length, "offline clips are kept");
	for (const [index, clip] of clips.entries()) {
		near(clip.start, before[index].start, FRAME, "placeholder start");
		near(clip.duration, before[index].duration, FRAME, "placeholder length");
	}
	assert.ok(difference(await frame(3.2), beforeFrames[3]) < 1.5, "the clip that was found shows");
});

await step("dialog: link the rest later", async () => {
	await openDialog("import");
	await dialog.getByText("This project is missing 2 files").waitFor();
	await dialog.locator("input[aria-label='Choose files']").setInputFiles([files["beach walk.mp4"], files["song.wav"]]);
	await dialog.getByText("This project is missing").waitFor({ state: "hidden", timeout: 30_000 });
	await window.keyboard.press("Escape");
	await dialog.waitFor({ state: "hidden" });
	const frames = await framesNow("relinked");
	const worst = Math.max(...frames.map((item, index) => difference(item, beforeFrames[index])));
	assert.ok(worst < 1.5, `the picture differs by ${worst.toFixed(2)}`);
	// The links survive closing and opening the project.
	const { project } = await callTool("get_timeline");
	await callTool("close_project");
	await callTool("open_project", { projectId: project.id });
	assert.ok(difference(await frame(0.5), beforeFrames[0]) < 1.5);
	return `largest picture difference ${worst.toFixed(2)}`;
});

await step("dialog: from the projects page, into a new project", async () => {
	await callTool("close_project");
	await openDialog("import");
	await dialog.locator("input[type=file]").first().setInputFiles([
		path.join(out, "Harbour film.otio"),
		...["beach walk.mp4", "Skyline.mp4", "song.wav"].map((name) => files[name]),
	]);
	await dialog.getByText("All 3 files found").waitFor();
	await dialog.getByRole("button", { name: "Import", exact: true }).click();
	await dialog.getByRole("button", { name: "Open it" }).click({ timeout: 30_000 });
	let now = null;
	for (let tries = 0; !now?.tracks; tries++) {
		assert.ok(tries < 200, "the new project opened");
		await window.waitForTimeout(100);
		now = await callTool("get_timeline").catch(() => null);
	}
	assert.equal(now.project.name, "Harbour film");
	assert.equal(clipsOf(now).length, before.length);
	const frames = await framesNow("new-project");
	const worst = Math.max(...frames.map((item, index) => difference(item, beforeFrames[index])));
	assert.ok(worst < 1.5, `the picture differs by ${worst.toFixed(2)}`);
	return `largest picture difference ${worst.toFixed(2)}`;
});

await step("dialog: files that can't be read are explained", async () => {
	const broken = path.join(out, "holiday.xml");
	writeFileSync(broken, "<html><body>Not a timeline</body></html>");
	await openDialog("import");
	await dialog.locator("input[type=file]").first().setInputFiles(broken);
	const message = await dialog.getByRole("alert").textContent();
	await window.waitForTimeout(600);
	await shot("dialog-problem");
	await window.keyboard.press("Escape");
	return message;
});

await finish();
