// A short look at a finished app, on any system and without other programs:
// it opens, edits, exports a video, and reads that video back. The release
// runs it on GitHub's own Macs and Windows before anything is published.
//
//   node test/smoke.mjs --packaged "<path to the program>"

import assert from "node:assert/strict";
import { statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { sharp, start } from "./harness.mjs";

const report = [];
const { log } = console;
console.log = (...parts) => {
	report.push(parts.join(" "));
	log(...parts);
};

const switches = (process.env.SMOKE_SWITCHES ?? "").split(" ").filter(Boolean);
const { app, callTool, step, frame, finish, out, fixtures } = await start("smoke", { switches }).catch((error) => {
	const text = String(error?.stack ?? error).slice(0, 3000).replaceAll("%", "%25").replaceAll("\r", "").replaceAll("\n", "%0A");
	log(process.env.GITHUB_ACTIONS ? `::error title=The app did not open::${text}` : error);
	process.exit(1);
});

const near = ([r, g, b], wanted, within, what) =>
	assert.ok([r, g, b].every((value, i) => Math.abs(value - wanted[i]) <= within), `${what}: ${[r, g, b]}, wanted ${wanted}`);

const picture = path.join(fixtures, "picture.png");
await sharp({ create: { width: 640, height: 360, channels: 3, background: "#208040" } })
	.composite([{ input: { create: { width: 320, height: 360, channels: 3, background: "#c04020" } }, left: 0, top: 0 }])
	.png()
	.toFile(picture);

/** Two seconds of a 440 Hz tone as a WAV file. */
const tone = path.join(fixtures, "tone.wav");
const samples = Int16Array.from({ length: 96_000 }, (_, i) => 8000 * Math.sin((i / 48_000) * 440 * 2 * Math.PI));
const head = Buffer.alloc(44);
head.write("RIFF", 0);
head.writeUInt32LE(36 + samples.byteLength, 4);
head.write("WAVEfmt ", 8);
head.writeUInt32LE(16, 16);
head.writeUInt16LE(1, 20);
head.writeUInt16LE(1, 22);
head.writeUInt32LE(48_000, 24);
head.writeUInt32LE(96_000, 28);
head.writeUInt16LE(2, 32);
head.writeUInt16LE(16, 34);
head.write("data", 36);
head.writeUInt32LE(samples.byteLength, 40);
writeFileSync(tone, Buffer.concat([head, Buffer.from(samples.buffer)]));

const film = path.join(out, "film.mp4");
const idOf = async (file) => (await callTool("import_media", { paths: [file] })).imported[0].mediaId;

await step("the app opens", async () => {
	const { version, name } = await app.evaluate(({ app: main }) => ({ version: main.getVersion(), name: main.getName() }));
	return `${name} ${version}, ${process.platform} ${process.arch}`;
});

await step("a picture on the timeline shows its colours", async () => {
	await callTool("create_project", { name: "Smoke", width: 640, height: 360, fps: 30 });
	await callTool("add_clip", { mediaId: await idOf(picture) });
	await callTool("add_clip", { mediaId: await idOf(tone) });
	const shown = await frame(0.5);
	near(shown.at(0.2, 0.5), [192, 64, 32], 6, "left");
	near(shown.at(0.8, 0.5), [32, 128, 64], 6, "right");
});

await step("an effect and a title change the picture", async () => {
	const { tracks } = await callTool("get_timeline");
	const clip = tracks.flatMap(({ clips }) => clips).find(({ type }) => type === "image");
	await callTool("add_effect", { elementId: clip.id, effect: "invert" });
	near((await frame(0.5)).at(0.2, 0.5), [63, 191, 223], 8, "inverted");
	await callTool("undo");
	await callTool("add_text", { text: "WWWWWW", start: 0, duration: 2 });
	const { data, info } = await frame(0.5);
	let white = 0;
	for (let i = 0; i < data.length; i += 3) if (Math.min(data[i], data[i + 1], data[i + 2]) > 220) white++;
	assert.ok(white > info.width * info.height * 0.005, `${white} white pixels`);
});

await step("it exports a video with sound", async () => {
	const started = Date.now();
	await callTool("export_video", { path: film, overwrite: true });
	const { size } = statSync(film);
	assert.ok(size > 10_000, `${size} bytes`);
	return `${Math.round(size / 1024)} KB in ${((Date.now() - started) / 1000).toFixed(1)} s`;
});

await step("it reads its own video back, picture and sound", async () => {
	await callTool("create_project", { name: "Back", width: 640, height: 360, fps: 30 });
	const clip = await callTool("add_clip", { mediaId: await idOf(film) });
	assert.ok(clip.duration >= 2 && clip.duration < 6, `${clip.duration} s`);
	const shown = await frame(1);
	near(shown.at(0.05, 0.1), [192, 64, 32], 14, "left");
	near(shown.at(0.95, 0.1), [32, 128, 64], 14, "right");
	const { loudness } = await callTool("listen", { start: 0.2, end: 1.8 });
	assert.ok(loudness.truePeakDb > -20 && loudness.truePeakDb < -5, JSON.stringify(loudness).slice(0, 200));
});

await finish();
// Shown on the run's page, where anyone can read it without opening the log.
if (process.env.GITHUB_ACTIONS) log(`::notice title=${process.platform} ${process.arch}::${report.join("\n").replaceAll("%", "%25").replaceAll("\n", "%0A")}`);
