// The marked part, J-K-L, the source viewer, media folders, and saving frames
// and GIFs. The film gets brighter all the time, so any picture tells which
// moment of the file it shows.

import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { ffmpeg, ffprobe, sharp, start } from "./harness.mjs";

const { window, callTool, step, frame, finish, shot, out, fixtures } = await start("range");
const film = path.join(fixtures, "ramp.mp4");
const tone = path.join(fixtures, "tone.wav");
ffmpeg(
	"-f", "lavfi", "-i", "nullsrc=s=640x360:r=30:d=8,format=gray,geq=lum='30+T*25'", "-f", "lavfi", "-i", "sine=f=440:d=8",
	"-c:v", "libx264", "-crf", 12, "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", film,
);
ffmpeg("-f", "lavfi", "-i", "sine=f=220:d=2", tone);

const near = (actual, wanted, within, what) => assert.ok(Math.abs(actual - wanted) <= within, `${what}: ${actual}, wanted ${wanted}`);
const timeline = () => callTool("get_timeline");
const clipsOf = ({ tracks }) => tracks.flatMap(({ clips }) => clips).toSorted((a, b) => a.start - b.start);
const playhead = async () => (await timeline()).playhead;
const press = (key) => window.keyboard.press(key);
const leaveFields = () => window.evaluate(() => document.activeElement?.blur?.());
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** The moment of the film a frame of the edit shows. */
const momentAt = async (time) => {
	const shown = await frame(time);
	return shown.at(0.5, 0.5)[1];
};

await callTool("create_project", { name: "Range", width: 640, height: 360, fps: 30 });
const { imported } = await callTool("import_media", { paths: [film, tone] });
const [filmId, toneId] = imported.map(({ mediaId }) => mediaId);
await callTool("place_media", { mediaId: filmId, mode: "append" });
await window.getByTestId("library").waitFor();
const brightness = {};
await step("the film's brightness tells the moment", async () => {
	for (const time of [1, 2, 3, 4, 5, 6, 7]) brightness[time] = await momentAt(time);
	assert.ok(brightness[7] > brightness[1] + 100, JSON.stringify(brightness));
});
const start_ = window.getByRole("slider", { name: "Start of the marked part" });
const end_ = window.getByRole("slider", { name: "End of the marked part" });

await step("I and O mark a part, and an agent sees what is marked", async () => {
	await leaveFields();
	await callTool("set_playhead", { time: 2 });
	await press("i");
	await callTool("set_playhead", { time: 4 });
	await press("o");
	assert.deepEqual((await timeline()).markedPart, { start: 2, end: 4 });
	await start_.waitFor();
	await shot("01-marked");
});

await step("the ends move by keyboard and by mouse, each as one undo step", async () => {
	await end_.focus();
	await press("ArrowRight");
	near((await timeline()).markedPart.end, 4 + 1 / 30, 0.001, "one frame later");
	await leaveFields();
	await press("Control+z");
	near((await timeline()).markedPart.end, 4, 0.001, "undone");
	// The whole film in view, so that both ends can be reached.
	await callTool("press", { action: "timeline-zoom-fit" });
	await pause(600);
	const box = await start_.boundingBox();
	const other = await end_.boundingBox();
	const perSecond = (other.x - box.x) / 2;
	await window.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await window.mouse.down();
	await window.keyboard.down("Alt");
	for (let at = 1; at <= 10; at++) await window.mouse.move(box.x + box.width / 2 - (perSecond * at) / 10, box.y + 4);
	await window.mouse.up();
	await window.keyboard.up("Alt");
	near((await timeline()).markedPart.start, 1, 0.1, "dragged");
	await press("Control+z");
	near((await timeline()).markedPart.start, 2, 0.001, "drag undone");
});

await step("looping stays inside the marked part", async () => {
	await window.getByRole("button", { name: "Loop the marked part" }).click();
	await callTool("set_playhead", { time: 3 });
	await callTool("playback", { action: "play" });
	const seen = [];
	for (let at = 0; at < 14; at++) {
		await pause(250);
		seen.push(await playhead());
	}
	await callTool("playback", { action: "pause" });
	assert.ok(seen.every((time) => time >= 1.95 && time <= 4.05), seen.join(" "));
	assert.ok(seen.some((time, index) => index > 0 && time < seen[index - 1]), "never started over");
	await window.getByRole("button", { name: "Loop the marked part" }).click();
});

await step("deleting the marked part closes the gap, in one undo step", async () => {
	await window.getByRole("button", { name: "Marked part", exact: true }).click();
	await window.getByRole("menuitem", { name: "Delete and close the gap" }).click();
	const after = await timeline();
	near(after.project.duration, 6, 0.01, "duration");
	assert.equal(clipsOf(after).length, 2);
	assert.equal(after.markedPart, undefined);
	near(await momentAt(3), brightness[5], 3, "what comes after the cut");
	await press("Control+z");
	const undone = await timeline();
	near(undone.project.duration, 8, 0.05, "duration after undo");
	assert.deepEqual(undone.markedPart, { start: 2, end: 4 });
	await press("Alt+x");
	assert.equal((await timeline()).markedPart, undefined);
});

await step("an agent cuts a part out, with or without the gap", async () => {
	near((await callTool("cut_range", { start: 1, end: 3 })).project.duration, 6, 0.05, "closed");
	await callTool("undo");
	const lifted = await callTool("cut_range", { start: 1, end: 3, closeGap: false });
	near(lifted.project.duration, 8, 0.05, "left open");
	assert.deepEqual(clipsOf(lifted).map(({ start }) => Math.round(start)), [0, 3]);
	await callTool("undo");
	assert.equal(clipsOf(await timeline()).length, 1);
});

await step("J, K and L play both ways and faster with every press", async () => {
	const over = async (ms) => {
		const from = await playhead();
		const started = Date.now();
		await pause(ms);
		return ((await playhead()) - from) / ((Date.now() - started) / 1000);
	};
	await callTool("set_playhead", { time: 0.5 });
	await press("l");
	const once = await over(1200);
	near(once, 1, 0.25, "L");
	await press("l");
	const twice = await over(1200);
	near(twice, 2, 0.4, "L L");
	await window.getByTitle("Playing fast").waitFor();
	await press("k");
	near(await over(400), 0, 0.01, "K");
	await press("j");
	const back = await over(1200);
	near(back, -1, 0.25, "J");
	await press("k");
	return `1x ${once.toFixed(2)}, 2x ${twice.toFixed(2)}, back ${back.toFixed(2)}`;
});

await step("holding K, J and L go one frame", async () => {
	await callTool("set_playhead", { time: 2 });
	await window.keyboard.down("k");
	await press("l");
	await press("l");
	near(await playhead(), 2 + 2 / 30, 0.001, "two frames on");
	await press("j");
	await window.keyboard.up("k");
	near(await playhead(), 2 + 1 / 30, 0.001, "one frame back");
});

await step("the source viewer puts the marked part of a file into the edit", async () => {
	await callTool("set_playhead", { time: 3 });
	await window.getByTestId("library").getByTitle("ramp.mp4").first().dblclick();
	const viewer = window.getByTestId("source-viewer");
	await viewer.waitFor();
	const bar = viewer.getByRole("slider", { name: "Position in the file" });
	const { width } = await bar.boundingBox();
	await bar.click({ position: { x: width * 0.25 + 1, y: 8 } });
	await press("i");
	await bar.click({ position: { x: width * 0.5 + 1, y: 8 } });
	await press("o");
	await shot("02-source-viewer");
	const before = await timeline();
	await press(",");
	const after = await timeline();
	const [, added] = clipsOf(after);
	assert.equal(clipsOf(after).length, 3);
	near(added.start, 3, 0.04, "goes to the playhead");
	near(after.project.duration, before.project.duration + added.duration, 0.02, "later clips move along");
	near(added.duration, 2, 0.1, "length of the part");
	near(await momentAt(4), brightness[3], 5, "shows the marked part of the file");
	await press("Escape");
	await viewer.waitFor({ state: "detached" });
	await press("Control+z");
	assert.equal(clipsOf(await timeline()).length, 1);
});

await step("an agent builds an edit from parts of files", async () => {
	const placed = await callTool("place_media", { mediaId: filmId, from: 5, to: 6, mode: "insert", time: 2 });
	near(placed.start, 2, 0.001, "start");
	near(placed.duration, 1, 0.04, "duration");
	near(await momentAt(2.5), brightness[5] + 12, 4, "shows the asked part");
	near(await momentAt(4), brightness[3], 3, "the rest moved along");
	await callTool("undo");
	await callTool("place_media", { mediaId: filmId, from: 5, to: 6, mode: "overwrite", time: 2 });
	near((await timeline()).project.duration, 8, 0.05, "overwrite keeps the length");
	near(await momentAt(4), brightness[4], 3, "nothing moved");
	await callTool("undo");
});

await step("a saved frame is the exported frame, in full size", async () => {
	const files = { png: path.join(out, "frame.png"), jpg: path.join(out, "frame.jpg"), film: path.join(out, "whole.mp4"), same: path.join(out, "same.png") };
	const saved = await callTool("save_frame", { path: files.png, time: 5 });
	await callTool("save_frame", { path: files.jpg, time: 5 });
	assert.deepEqual([saved.width, saved.height], [640, 360]);
	assert.ok(saved.bytes > 0);
	await callTool("export_video", { path: files.film, start: 5, end: 5.5, quality: "very_high" });
	ffmpeg("-i", files.film, "-frames:v", 1, files.same);
	const mean = async (file) => {
		const { format, width } = await sharp(file).metadata();
		return { format, width, value: (await sharp(file).stats()).channels[1].mean };
	};
	const [png, jpg, video] = [await mean(files.png), await mean(files.jpg), await mean(files.same)];
	assert.deepEqual([png.format, jpg.format, png.width, jpg.width], ["png", "jpeg", 640, 640]);
	near(png.value, video.value, 3, "PNG and video");
	near(jpg.value, png.value, 2, "JPG and PNG");
	await assert.rejects(callTool("save_frame", { path: files.png }), /already exists/);
	await assert.rejects(callTool("save_frame", { path: path.join(out, "frame.exe") }), /must end in/);
	return `${png.value.toFixed(1)} / ${jpg.value.toFixed(1)} / ${video.value.toFixed(1)}`;
});

await step("a GIF has the asked size, speed and pictures", async () => {
	const file = path.join(out, "part.gif");
	const made = await callTool("export_gif", { path: file, width: 320, fps: 10, start: 2, end: 5 });
	assert.ok(made.bytes > 0);
	const [width, height] = ffprobe("-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file).trim().split(",").map(Number);
	assert.deepEqual([width, height], [320, 180]);
	near(Number(ffprobe("-show_entries", "format=duration", "-of", "csv=p=0", file)), 3, 0.11, "duration");
	// Pictures that look the same are written once and stay longer, so what counts is what it shows at every tenth of a second.
	ffmpeg("-i", file, "-vf", "fps=10", path.join(out, "gif-%02d.png"));
	const perTenth = (brightness[7] - brightness[1]) / 60;
	for (let tenth = 0; tenth < 30; tenth++) {
		const { channels } = await sharp(path.join(out, `gif-${String(tenth + 1).padStart(2, "0")}.png`)).stats();
		near(channels[1].mean, brightness[1] + perTenth * (10 + tenth), perTenth * 1.6, `${tenth / 10} s into the GIF`);
	}
	return `${Math.round(made.bytes / 1024)} KB`;
});

await step("stopping a GIF in the export panel leaves no file behind", async () => {
	const making = callTool("export_gif", { path: path.join(out, "stopped.gif"), width: 1280, fps: 50 }).then(() => "finished", (error) => error.message);
	await press("Control+e");
	const panel = window.getByTestId("export-panel");
	await panel.getByRole("button", { name: "Stop export" }).click({ timeout: 20_000 });
	assert.match(await making, /stopped/);
	assert.deepEqual(readdirSync(out).filter((name) => /stopped|\.part$/.test(name)), []);
	await panel.getByRole("heading", { name: "Export" }).waitFor();
	await panel.getByText("GIF", { exact: true }).click();
	await shot("03-export-gif");
	await panel.getByText("Picture", { exact: true }).click();
	await panel.getByRole("button", { name: "Save picture" }).waitFor();
	await shot("04-export-picture");
	await press("Escape");
});

await step("media goes into folders, and search finds it there", async () => {
	const { id, folders } = await callTool("organize_media", { action: "create", name: "Música", mediaIds: [toneId] });
	assert.deepEqual(folders, [{ folderId: id, name: "Música", mediaIds: [toneId] }]);
	const library = window.getByTestId("library");
	await library.getByRole("button", { name: /Música/ }).waitFor();
	assert.equal(await library.getByText("tone.wav").count(), 0);
	await shot("05-folders");
	await library.getByLabel("Search media").fill("tone");
	await library.getByText("tone.wav").first().waitFor();
	await library.getByLabel("Search media").fill("");
	await library.getByRole("button", { name: /Música/ }).click();
	await library.getByText("tone.wav").first().waitFor();
	assert.equal(await library.getByText("ramp.mp4").count(), 0);
	await library.getByTitle(/Back to all media/).click();
	await callTool("organize_media", { action: "rename", folderId: id, name: "Sounds" });
	await library.getByRole("button", { name: /Sounds/ }).waitFor();
	assert.equal((await callTool("organize_media", { action: "delete", folderId: id })).folders, undefined);
	await library.getByText("tone.wav").first().waitFor();
});

await step("marks, folders and what a file is like survive closing the project", async () => {
	await callTool("mark_range", { start: 1, end: 6 });
	await callTool("organize_media", { action: "create", name: "Kept", mediaIds: [toneId] });
	const { project } = await timeline();
	await callTool("press", { action: "save-project" });
	await callTool("close_project");
	await callTool("open_project", { projectId: project.id });
	const again = await timeline();
	assert.deepEqual(again.markedPart, { start: 1, end: 6 });
	assert.equal(again.mediaFolders[0].name, "Kept");
});

await step("a mark drags smoothly over 240 clips", async () => {
	const add = (index) => ({ tool: "add_text", args: { text: `T${index}`, start: index / 10, duration: 0.1 } });
	for (let from = 0; from < 240; from += 80) await callTool("edit_many", { steps: Array.from({ length: 80 }, (_, at) => add(from + at)) });
	await callTool("press", { action: "timeline-zoom-fit" });
	await pause(1500);
	const box = await end_.boundingBox();
	const frames = window.evaluate(() => new Promise((resolve) => {
		const times = [];
		let last = performance.now();
		const tick = (now) => {
			times.push(now - last);
			last = now;
			if (times.length < 90) requestAnimationFrame(tick);
			else resolve(times.slice(5).toSorted((a, b) => a - b));
		};
		requestAnimationFrame(tick);
	}));
	await window.mouse.move(box.x + box.width / 2, box.y + 6);
	await window.mouse.down();
	for (let at = 0; at < 80; at++) await window.mouse.move(box.x + 5 + 60 * Math.sin(at / 9), box.y + 6);
	const times = await frames;
	await window.mouse.up();
	const at = (share) => times[Math.floor(times.length * share)];
	assert.ok(at(0.5) < 34, `half of the frames took over ${at(0.5).toFixed(1)} ms`);
	return `half under ${at(0.5).toFixed(1)} ms, 95% under ${at(0.95).toFixed(1)} ms`;
});

assert.ok(statSync(film).size > 0);
await finish();
