// Reading text aloud with the voices of this computer, and the script panel
// before anything was listened to (what comes after needs the speech model).

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { ffmpeg, start } from "./harness.mjs";

const { window, callTool, step, finish, shot, out, fixtures } = await start("speech");
const library = window.getByTestId("library");
const clipsOf = ({ tracks }, type) => tracks.filter((track) => !type || track.type === type).flatMap(({ clips }) => clips).toSorted((a, b) => a.start - b.start);
const timeline = () => callTool("get_timeline");
const near = (actual, wanted, within, what) => assert.ok(Math.abs(actual - wanted) <= within, `${what}: ${actual}, wanted ${wanted}`);
/** How loud part of a file is, in dB. */
const loudness = (file, from, length) => {
	const text = execFileSync(process.platform === "win32" ? "cmd" : "sh", [process.platform === "win32" ? "/c" : "-c", `ffmpeg -hide_banner -nostats -ss ${from} -t ${length} -i "${file}" -af volumedetect -f null - 2>&1`], { encoding: "utf8", windowsVerbatimArguments: true });
	return Number(/mean_volume: (-?[\d.]+|-inf)/.exec(text)?.[1].replace("-inf", "-200"));
};

await callTool("create_project", { name: "Speech", width: 640, height: 360, fps: 30 });
const voices = await callTool("list_voices");

await step("this computer has voices", async () => {
	assert.ok(voices.length > 0);
	assert.ok(voices.every(({ id, name, language }) => id && name && /^[a-z]{2}/i.test(language)));
	return voices.map(({ name }) => name).join(", ");
});

let first;
await step("an agent has a text read aloud at a time", async () => {
	first = await callTool("read_aloud", { text: "Hello there. This is the first sentence.", at: 1 });
	near(first.start, 1, 0.04, "start");
	assert.ok(first.duration > 1 && first.duration < 8, `${first.duration} s`);
	const slow = await callTool("read_aloud", { text: "Hello there. This is the first sentence.", at: 20, rate: 0.5 });
	assert.ok(slow.duration > first.duration * 1.4, `${slow.duration} against ${first.duration}`);
	await callTool("undo");
	assert.equal(clipsOf(await timeline(), "audio").length, 1);
	return `${first.duration.toFixed(1)} s`;
});

await step("it is heard in the export, where the clip is", async () => {
	const file = path.join(out, "read.wav");
	await callTool("export_video", { path: file });
	const [before, during] = [loudness(file, 0, 0.9), loudness(file, 1.1, 1)];
	assert.ok(before < -70 && during > -45, `${before} dB before, ${during} dB during`);
	return `${during} dB`;
});

await step("titles are read at their own times and never over each other", async () => {
	const texts = ["One", "A much longer sentence that hardly fits into its place", "Three"];
	const titles = [];
	for (const [index, text] of texts.entries()) titles.push(await callTool("add_text", { text, start: 10 + index * 2, duration: 2 }));
	const read = await callTool("read_titles_aloud", { elementIds: titles.map(({ id }) => id) });
	assert.equal(read.clipsAdded, 3);
	const clips = clipsOf(read.timeline, "audio").filter(({ start }) => start > 9);
	near(clips[0].start, 10, 0.05, "first");
	for (let at = 1; at < clips.length; at++) assert.ok(clips[at].start >= clips[at - 1].end - 0.001, "voices overlap");
	assert.equal((await timeline()).media.length, read.timeline.media.length);
	await callTool("undo");
	assert.equal(clipsOf(await timeline(), "audio").length, 1);
	return `${read.readFaster} read faster, ${read.startLater} start later`;
});

await step("text with quotes, code and other scripts is only ever read, never run", async () => {
	const marker = path.join(fixtures, "ran.txt");
	const clip = await callTool("read_aloud", { text: `It's "quoted"; $(New-Item '${marker}') \`echo\` & 'ok' <b>tag</b> €5`, at: 30 });
	assert.ok(clip.duration > 1);
	const { existsSync } = await import("node:fs");
	assert.equal(existsSync(marker), false);
	await callTool("undo");
});

await step("the panel reads what is typed, and adds it at the playhead", async () => {
	await library.getByRole("tab", { name: "Read aloud" }).click();
	await library.getByLabel("Text to read aloud").fill("This one comes from the panel.");
	await shot("01-read-aloud");
	await callTool("set_playhead", { time: 5 });
	await library.getByRole("button", { name: "Add at playhead" }).click();
	let added;
	for (let tries = 0; tries < 60 && !added; tries++) {
		await window.waitForTimeout(250);
		added = clipsOf(await timeline(), "audio").find(({ start }) => Math.abs(start - 5) < 0.05);
	}
	assert.ok(added, "no clip at the playhead");
	await library.getByRole("button", { name: "Listen" }).click();
	await library.getByRole("button", { name: "Stop" }).first().click();
	await library.getByRole("button", { name: "Listen" }).waitFor();
});

await step("the script panel offers to listen once there is a clip with sound", async () => {
	await window.evaluate(() => document.activeElement?.blur?.());
	await window.keyboard.press("Alt+s");
	await library.getByRole("button", { name: "Make the script" }).waitFor();
	await shot("02-script");
	const script = await callTool("get_script");
	assert.equal(script.sentences.length, 0);
	assert.match(script.note, /transcribe_script/);
	await assert.rejects(callTool("cut_words", { quotes: [{ text: "hello" }] }), /not said on the timeline/);
	await assert.rejects(callTool("cut_filler_words"), /No filler words/);
});

ffmpeg("-version");
await finish();
