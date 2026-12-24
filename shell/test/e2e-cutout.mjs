// Removing backgrounds and light copies in the real app. A tiny network that
// answers "how bright is it" stands in for the real one, so nothing is
// downloaded and every test knows exactly what must stay: the white disc.
//
//   node test/e2e-cutout.mjs --packaged "<path to exe>"

import assert from "node:assert/strict";
import path from "node:path";
import { ffmpeg, sharp, start } from "./harness.mjs";
import { tinyModel } from "./lab/tiny-model.mjs";

const { callTool, step, frame, finish, shot, fixtures, window, problems } = await start("cutout");
const at = (name) => path.join(fixtures, name);
const near = (actual, expected, by, what) => assert.ok(Math.abs(actual - expected) <= by, `${what}: ${actual}, expected ${expected} (within ${by})`);
const timeline = () => callTool("get_timeline");
const allClips = async () => (await timeline()).tracks.flatMap((track) => track.clips);
const clipOf = async (id) => (await allClips()).find((clip) => clip.id === id);

// What the app asks Hugging Face for.
const asked = [];
let isOffline = false;
let waits = 0;
await window.context().route("https://huggingface.co/**", async (route) => {
	const url = route.request().url();
	asked.push(url.split("/").at(-1));
	if (isOffline) return route.abort("internetdisconnected");
	if (waits > 0) await new Promise((resolve) => setTimeout(resolve, waits));
	const headers = { "access-control-allow-origin": "*" };
	if (url.endsWith("config.json")) return route.fulfill({ headers, contentType: "application/json", body: JSON.stringify({ model_type: "modnet" }) });
	if (url.endsWith("onnx/model.onnx")) return route.fulfill({ headers, contentType: "application/octet-stream", body: tinyModel() });
	return route.fulfill({ status: 404, headers, body: "" });
});

// A white disc that crosses a dark blue room, and a photo of the same.
const RATE = 30;
const disc = (seconds) => ({ x: 160 + 100 * seconds, y: 180 });
const RADIUS = 60;
const room = (size, length) => ["-f", "lavfi", "-i", `color=c=0x101850:s=${size}:r=${RATE}:d=${length}`];
const isIn = `lte(hypot(X-(160+100*T),Y-180),${RADIUS})`;
const drawn = (length) => [...room("640x360", length), "-vf", `format=rgb24,geq=r='if(${isIn},250,16)':g='if(${isIn},250,24)':b='if(${isIn},250,80)'`];
ffmpeg(...drawn(3), "-pix_fmt", "yuv420p", "-c:v", "libx264", "-crf", 12, "-g", 30, at("disc.mp4"));
ffmpeg(...drawn(0.1), "-frames:v", 1, at("photo.png"));
// Bigger than full HD, with a bar that says which moment it is.
ffmpeg(
	...["-f", "lavfi", "-i", `color=c=black:s=2560x1440:r=${RATE}:d=2`, "-f", "lavfi", "-i", `color=c=white:s=80x1440:r=${RATE}:d=2`],
	...["-filter_complex", "[0:v][1:v]overlay=x='1000*t':y=0:shortest=1[v]", "-map", "[v]", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "veryfast", at("big.mp4")],
);

const media = {};
let clip;
await step("a project with the test films over something green", async () => {
	await callTool("create_project", { name: "Cut out", width: 640, height: 360, fps: RATE });
	const { imported } = await callTool("import_media", { paths: [at("disc.mp4"), at("photo.png"), at("big.mp4")] });
	for (const { mediaId, name } of imported) media[name.split(".")[0]] = mediaId;
	assert.equal(Object.keys(media).length, 3);
	const green = await callTool("add_shape", { shape: "rectangle", start: 0, duration: 3 }).catch(() => null);
	if (green) await callTool("delete_clips", { elementIds: [green.id] });
	ffmpeg("-f", "lavfi", "-i", `color=c=0x10a020:s=640x360:r=${RATE}:d=3`, "-pix_fmt", "yuv420p", "-c:v", "libx264", at("green.mp4"));
	const { imported: more } = await callTool("import_media", { paths: [at("green.mp4")] });
	media.green = more[0].mediaId;
	await callTool("add_clip", { mediaId: media.green, start: 0 });
	clip = await callTool("add_clip", { mediaId: media.disc, start: 0 });
});

const isWhite = ([r, g, b]) => r > 200 && g > 200 && b > 200;
const isGreen = ([r, g, b]) => g > 110 && r < 80 && b < 90;
const isBlue = ([r, g, b]) => b > 50 && r < 50 && g < 60;

/** The size and middle of what is white, in canvas pixels. */
function whiteIn({ data, info }) {
	let [sum, sumX, sumY] = [0, 0, 0];
	const scale = 640 / info.width;
	for (let y = 0; y < info.height; y++) {
		for (let x = 0; x < info.width; x++) {
			// Red is in neither the room nor the green.
			const share = Math.max(0, data[(y * info.width + x) * 3] - 20) / 230;
			sum += share;
			sumX += share * (x + 0.5);
			sumY += share * (y + 0.5);
		}
	}
	return { radius: Math.sqrt((sum * scale * scale) / Math.PI), x: (sumX / sum) * scale, y: (sumY / sum) * scale };
}
const checkCut = async (time, name) => {
	const picture = await frame(time, name);
	const { x, y, radius } = whiteIn(picture);
	const place = disc(time);
	near(x, place.x, 3, `disc from the left at ${time} s`);
	near(y, place.y, 2, `disc from the top at ${time} s`);
	assert.ok(isWhite(picture.at(place.x / 640, 0.5)), `the disc stays at ${time} s`);
	for (const [u, v] of [[0.02, 0.05], [0.98, 0.05], [0.02, 0.95], [0.98, 0.95]]) {
		assert.ok(isGreen(picture.at(u, v)), `the room is gone at ${time} s: ${picture.at(u, v)}`);
	}
	return radius;
};

await step("a film loses its background, in the right place at every moment", async () => {
	assert.ok(isBlue((await frame(1)).at(0.02, 0.05)), "the room is there first");
	const made = await callTool("cut_out", { elementId: clip.id, softness: 0 });
	assert.deepEqual([made.cutOut, made.subject, made.softness], [true, "people", 0]);
	assert.equal((await clipOf(clip.id)).cutOut, "people");
	const sizes = [];
	for (const time of [0, 0.5, 1, 1.7, 2.9]) sizes.push(await checkCut(time, `cut-${time}`));
	for (const size of sizes) near(size, RADIUS, 2.5, "the disc's size");
	return `radius ${sizes.map((size) => size.toFixed(1)).join(", ")}`;
});

await step("the network is fetched once, then kept", async () => {
	const before = asked.length;
	assert.ok(asked.includes("model.onnx"), `asked for ${asked}`);
	assert.equal(asked.filter((name) => name === "model.onnx").length, 1);
	return `${before} requests`;
});

await step("edge, softness and keeping the background", async () => {
	const size = async () => whiteIn(await frame(1)).radius;
	const start = await size();
	await callTool("cut_out", { elementId: clip.id, edge: -100 });
	const small = await size();
	assert.ok(small < start - 1.5, `shrinks from ${start} to ${small}`);
	await callTool("cut_out", { elementId: clip.id, edge: 0, softness: 100 });
	const soft = await frame(1, "soft");
	const edge = soft.at((disc(1).x + RADIUS) / 640, 0.5);
	assert.ok(edge[0] > 40 && edge[0] < 235, `half see-through at the edge: ${edge}`);
	await callTool("cut_out", { elementId: clip.id, softness: 0, keepBackground: true });
	const turned = await frame(1, "kept-background");
	assert.ok(isGreen(turned.at(disc(1).x / 640, 0.5)), "a hole where the disc was");
	assert.ok(isBlue(turned.at(0.02, 0.05)), "the room is back");
	await callTool("cut_out", { elementId: clip.id, keepBackground: false });
	await checkCut(1);
	return `${small.toFixed(1)} < ${start.toFixed(1)}`;
});

await step("off, undo and redo", async () => {
	await callTool("cut_out", { elementId: clip.id, remove: true });
	assert.ok(isBlue((await frame(1)).at(0.02, 0.05)), "off: the room is back");
	await callTool("undo");
	await checkCut(1);
	await callTool("redo");
	assert.ok(isBlue((await frame(1)).at(0.02, 0.05)), "redo");
	await callTool("undo");
});

await step("a cut-out follows speed, playing backwards, slow motion and steadying", async () => {
	await callTool("update_clip", { elementId: clip.id, reverse: true });
	near(whiteIn(await frame(1)).x, disc(2 - 1 / RATE).x, 4, "backwards");
	assert.ok(isGreen((await frame(1)).at(0.02, 0.05)));
	await callTool("undo");
	await callTool("update_clip", { elementId: clip.id, speed: 0.5, slowMotion: "smooth" });
	const slow = await frame(2 + 1 / RATE, "slow");
	near(whiteIn(slow).x, disc(1 + 1 / RATE / 2).x, 3, "between two pictures");
	near(whiteIn(slow).radius, RADIUS, 3, "between two pictures, the disc's size");
	assert.ok(isGreen(slow.at(0.02, 0.05)));
	await callTool("undo");
	await callTool("stabilize_clip", { elementId: clip.id, mode: "smooth", maxZoom: 5 });
	const steady = await frame(1, "steady");
	assert.ok(isGreen(steady.at(0.02, 0.05)) && isWhite(steady.at(whiteIn(steady).x / 640, 0.5)), "steadied and cut out");
	await callTool("undo");
	await checkCut(1);
});

await step("footage that comes into a clip later is cut out when asked", async () => {
	await callTool("delete_clips", { elementIds: [clip.id] });
	// Another copy of the same file already has everything.
	const { imported } = await callTool("import_media", { paths: [at("disc.mp4")] });
	const other = imported[0].mediaId;
	clip = await callTool("add_clip", { mediaId: other, start: 0, sourceStart: 0.2, duration: 0.6 });
	await callTool("cut_out", { elementId: clip.id });
	const inside = await frame(0.3);
	assert.ok(isGreen(inside.at(0.02, 0.05)));
	await callTool("update_clip", { elementId: clip.id, sourceStart: 0, duration: 3 });
	assert.ok(isBlue((await frame(2.5)).at(0.02, 0.05)), "the new part still has its room");
	await callTool("cut_out", { elementId: clip.id, softness: 0 });
	for (const time of [0.1, 0.5, 1.3, 1.35, 2.5]) await checkCut(time);
});

await step("a photo becomes a new picture without background", async () => {
	const photo = await callTool("add_clip", { mediaId: media.photo, start: 3, duration: 1 });
	await callTool("add_clip", { mediaId: media.green, start: 3, duration: 1 });
	const made = await callTool("cut_out", { elementId: photo.id });
	assert.match(made.name, /photo \(cut out\)\.png/);
	const after = await clipOf(photo.id);
	assert.equal(after.mediaId, made.mediaId);
	await callTool("undo");
	assert.equal((await clipOf(photo.id)).mediaId, media.photo, "undo brings the photo back");
	await callTool("redo");
	await callTool("delete_clips", { elementIds: (await allClips()).filter(({ id }) => id !== photo.id).map(({ id }) => id) });
	const alone = await frame(3.5, "photo");
	assert.ok(isWhite(alone.at(160 / 640, 0.5)) && Math.max(...alone.at(0.02, 0.05)) < 12, `the disc alone: ${alone.at(0.02, 0.05)}`);
	near(whiteIn(alone).radius, RADIUS, 2.5, "its size");
	for (let i = 0; i < 1; i++) await callTool("undo");
});

const inspector = window.getByTestId("inspector");
const openTab = async () => {
	await window.locator(`[data-element-id="${clip.id}"], #element-${clip.id}`).first().click({ timeout: 3000 }).catch(() => window.getByText("disc.mp4").last().click());
	await inspector.getByRole("tab", { name: "Cut out" }).click();
};

await step("the Cut out tab: off, people, and its sliders", async () => {
	await callTool("set_playhead", { time: 1 });
	await openTab();
	await shot("tab-on");
	await inspector.getByRole("tab", { name: "Off", exact: true }).click();
	await inspector.getByText("the app downloads what it needs").waitFor();
	assert.equal((await clipOf(clip.id)).cutOut, undefined);
	await shot("tab-off");
	await inspector.getByRole("tab", { name: "People", exact: true }).click();
	await inspector.getByRole("slider", { name: "Edge" }).waitFor();
	assert.equal((await clipOf(clip.id)).cutOut, "people");
	// Reached with the Tab key, a slider moves with the arrows, and each press is kept.
	const place = (await callTool("get_timeline")).playhead;
	await inspector.getByRole("tab", { name: "People", exact: true }).focus();
	await window.keyboard.press("Tab");
	await window.keyboard.press("ArrowLeft");
	await inspector.getByText("-1", { exact: true }).waitFor();
	await window.keyboard.press("ArrowLeft");
	await inspector.getByText("-2", { exact: true }).waitFor();
	assert.equal((await callTool("get_timeline")).playhead, place, "the playhead stays");
	await callTool("undo");
	await inspector.getByText("-1", { exact: true }).waitFor();
	await callTool("undo");
	assert.equal(await inspector.getByRole("slider", { name: "Edge" }).getAttribute("aria-valuenow"), "0");
	await window.emulateMedia({ colorScheme: "light" });
	await shot("tab-light");
	await window.emulateMedia({ colorScheme: null });
});

await step("stopping, and having no internet", async () => {
	const { imported } = await callTool("import_media", { paths: [at("disc.mp4")] });
	await callTool("delete_clips", { elementIds: (await allClips()).map(({ id }) => id) });
	clip = await callTool("add_clip", { mediaId: imported[0].mediaId, start: 0 });
	await openTab();
	// The other network isn't here yet, and arrives slowly.
	waits = 4000;
	await inspector.getByRole("tab", { name: "Anything", exact: true }).click();
	await inspector.getByRole("button", { name: "Stop" }).click();
	await inspector.getByRole("tab", { name: "Off", exact: true }).waitFor();
	assert.equal((await clipOf(clip.id)).cutOut, undefined);
	waits = 0;
	isOffline = true;
	const known = problems.length;
	await assert.rejects(callTool("cut_out", { elementId: clip.id, subject: "anything" }), /internet|graphics card/i);
	problems.splice(known);
	isOffline = false;
	// Afterwards it still works.
	await callTool("cut_out", { elementId: clip.id, softness: 0 });
	await callTool("add_clip", { mediaId: media.green, start: 0 });
	await window.waitForTimeout(300);
	problems.splice(known);
});

await step("a clip that moves while it's being cut out still gets its cut-out", async () => {
	const { imported } = await callTool("import_media", { paths: [at("disc.mp4")] });
	await callTool("delete_clips", { elementIds: (await allClips()).map(({ id }) => id) });
	await callTool("add_clip", { mediaId: media.green, start: 0 });
	const moving = await callTool("add_clip", { mediaId: imported[0].mediaId, start: 0 });
	const other = await callTool("add_clip", { mediaId: media.green, start: 0 });
	const trackOf = async (id) => (await timeline()).tracks.find(({ clips }) => clips.some((one) => one.id === id)).id;
	const [from, to] = [await trackOf(moving.id), await trackOf(other.id)];
	assert.notEqual(from, to);
	const cutting = callTool("cut_out", { elementId: moving.id });
	await callTool("update_clip", { elementId: moving.id, trackId: to, start: 4 });
	await cutting;
	assert.equal(await trackOf(moving.id), to);
	assert.equal((await clipOf(moving.id)).cutOut, "people");
});

const stored = () =>
	window.evaluate(async () => {
		const names = [];
		const root = await navigator.storage.getDirectory();
		for await (const [folder, handle] of root.entries()) {
			if (!folder.startsWith("media-files-")) continue;
			for await (const [name, file] of handle.entries()) names.push([name, (await file.getFile()).size]);
		}
		return names;
	});

await step("light copies: made, played in the preview, never exported", async () => {
	const before = await allClips();
	await callTool("delete_clips", { elementIds: before.map(({ id }) => id) });
	const big = await callTool("add_clip", { mediaId: media.big, start: 0 });
	await window.getByRole("tablist", { name: "Library" }).getByRole("tab", { name: "Settings" }).click();
	await window.getByText("Smooth preview").scrollIntoViewIfNeeded();
	await window.getByRole("tab", { name: "Big videos" }).click();
	await shot("light-copies");
	let copies = [];
	for (let i = 0; i < 120 && copies.length === 0; i++) {
		await window.waitForTimeout(500);
		// Its name is there from the start, the film once it's finished.
		copies = (await stored()).filter(([name, size]) => name === `${media.big}.proxy` && size > 0);
	}
	assert.equal(copies.length, 1, "one light copy, of the big one");
	// One that is stopped leaves nothing behind.
	await window.getByRole("tab", { name: "All videos" }).click();
	await window.waitForTimeout(150);
	await window.getByRole("tab", { name: "Big videos" }).click();
	await window.waitForTimeout(1500);
	for (const [name, size] of await stored()) assert.ok(!name.endsWith(".proxy") || size > 0, `${name} was left empty`);
	// The preview shows the light copy at the right moment.
	await callTool("set_playhead", { time: 1.2 });
	await window.waitForTimeout(1200);
	const canvas = window.locator("canvas").first();
	const box = await canvas.boundingBox();
	const png = await window.screenshot({ clip: box, path: at("preview.png") });
	const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
	let [sum, sumX] = [0, 0];
	const row = Math.round(info.height * 0.3);
	for (let x = 0; x < info.width; x++) {
		const value = Math.max(0, data[(row * info.width + x) * 3] - 60);
		sum += value;
		sumX += value * (x + 0.5);
	}
	near(sumX / sum / info.width, (1200 + 40) / 2560, 0.02, "the bar in the preview");
	await callTool("delete_clips", { elementIds: [big.id] });
	await callTool("undo");
	for (const { mediaId } of await allClips()) assert.equal(mediaId, media.big);
	return `${Math.round(copies[0][1] / 1024)} KB`;
});

await step("cut-outs and light copies are there after closing and opening", async () => {
	await callTool("delete_clips", { elementIds: (await allClips()).map(({ id }) => id) });
	await callTool("add_clip", { mediaId: media.green, start: 0 });
	clip = await callTool("add_clip", { mediaId: media.disc, start: 0 });
	const requests = asked.length;
	await callTool("cut_out", { elementId: clip.id, softness: 0 });
	const { project } = await timeline();
	await callTool("close_project");
	await callTool("open_project", { projectId: project.id });
	await checkCut(1.7, "reopened");
	assert.equal(asked.length, requests, "nothing was looked at again");
	const file = at("out.mp4");
	await callTool("export_video", { path: file, quality: "high" });
	ffmpeg("-ss", 1, "-i", file, "-frames:v", 1, at("out.png"));
	const { data, info } = await sharp(at("out.png")).removeAlpha().raw().toBuffer({ resolveWithObject: true });
	const pixel = (x, y) => [...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)];
	assert.ok(isWhite(pixel(260, 180)) && isGreen(pixel(10, 10)), `exported: ${pixel(260, 180)} and ${pixel(10, 10)}`);
	await shot("end");
});

await finish();
