// Grading by looking at the picture, and turning a timeline into another shape,
// in the real app: auto colour, the grey-spot picker, matching two shots, handing
// a grade on, smooth skin, and a 9:16 copy that keeps the subject in view.
//
//   AS_TIMELINE_DEV_URL=http://127.0.0.1:3111 node test/e2e-color.mjs
//   node test/e2e-color.mjs --packaged "<path to exe>"

import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { difference, ffmpeg, ffprobe, start } from "./harness.mjs";

const { callTool, step, frame, finish, shot, fixtures, out, window } = await start("color");
const at = (name) => path.join(fixtures, name);
const near = (actual, expected, by, what) => assert.ok(Math.abs(actual - expected) <= by, `${what}: ${actual}, expected ${expected} (give or take ${by})`);
const [W, H] = [640, 360];

const allClips = async () => (await callTool("get_timeline")).tracks.flatMap((track) => track.clips);
const clipOf = async (id) => (await allClips()).find((clip) => clip.id === id);
const clear = async () => {
	const ids = (await allClips()).map(({ id }) => id);
	if (ids.length > 0) await callTool("delete_clips", { elementIds: ids });
};

/** A street-like picture: greys from dark to light, some colour, and a neutral card. */
const CARD = { x: 0.88, y: 0.2 };
function view(x, y) {
	const [u, v] = [x / W, y / H];
	if (Math.abs(u - CARD.x) < 0.07 && Math.abs(v - CARD.y) < 0.12) return [150, 150, 150];
	if (u > 0.1 && u < 0.3 && v > 0.55 && v < 0.9) return [170, 60, 50];
	if (u > 0.4 && u < 0.6 && v > 0.6 && v < 0.85) return [60, 120, 70];
	if (u > 0.68 && u < 0.8 && v > 0.5 && v < 0.9) return [60, 80, 150];
	const grey = 24 + 206 * (0.5 + 0.5 * Math.sin(x * 0.03 + Math.sin(y * 0.05))) * (0.35 + 0.65 * v);
	return [grey, grey, grey];
}
function film(name, frames, pixel) {
	const raw = Buffer.alloc(W * H * 3 * frames);
	let index = 0;
	for (let n = 0; n < frames; n++) {
		for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (const value of pixel(x, y, n)) raw[index++] = Math.max(0, Math.min(255, Math.round(value)));
	}
	writeFileSync(at(`${name}.rgb`), raw);
	ffmpeg("-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${W}x${H}`, "-r", 30, "-i", at(`${name}.rgb`), "-pix_fmt", "yuv420p", "-c:v", "libx264", "-crf", 10, "-g", 30, at(`${name}.mp4`));
}
/** The same view in lamp light, too dark and a bit hazy. Light multiplies what the sensor counts, not the numbers in the file. */
const toLight = (value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
const fromLight = (light) => 255 * (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055);
const warm = (color) => color.map((value, i) => fromLight(toLight(value) * [0.63, 0.52, 0.4][i] + 0.008));
film("good", 45, view);
film("warm", 90, (x, y) => warm(view(x, y)));
// Someone in a red shirt walks from left to right in front of a grey wall.
const walker = (n) => 90 + ((W - 180) * n) / 89;
film("walk", 90, (x, y, n) => {
	const [dx, dy] = [x - walker(n), y - 200];
	if (Math.abs(dx) < 26 && dy > -20 && dy < 130) return [205, 30, 36];
	if (Math.hypot(dx, dy + 50) < 26) return [214, 160, 130];
	const wall = 96 + 10 * Math.sin(x * 0.02) + 6 * Math.sin(y * 0.03);
	return [wall, wall, wall];
});

const mean = ({ data }) => {
	const sum = [0, 0, 0];
	for (let i = 0; i < data.length; i++) sum[i % 3] += data[i];
	return sum.map((value) => value / (data.length / 3));
};
const cast = ([r, , b]) => r - b;
const spread = ({ data }) => {
	const values = [];
	for (let i = 0; i < data.length; i += 3) values.push((data[i] + data[i + 1] + data[i + 2]) / 3);
	values.sort((a, b) => a - b);
	return values[Math.floor(values.length * 0.98)] - values[Math.floor(values.length * 0.02)];
};
const isRed = (r, g, b) => r > 150 && g < 90 && b < 90;

const media = {};
await step("a project with the test films", async () => {
	await callTool("create_project", { name: "Color", width: W, height: H, fps: 30 });
	const { imported } = await callTool("import_media", { paths: ["good.mp4", "warm.mp4", "walk.mp4"].map(at) });
	for (const { mediaId, name } of imported) media[path.parse(name).name] = mediaId;
	assert.equal(Object.keys(media).length, 3);
});

let clip;
let before;
await step("auto colour takes out a cast and opens up a flat picture", async () => {
	clip = await callTool("add_clip", { mediaId: media.warm });
	before = await frame(1, "warm");
	const { clips } = await callTool("auto_color", { elementIds: [clip.id] });
	assert.equal(clips[0].changed, true);
	const after = await frame(1, "auto");
	const [was, is] = [Math.abs(cast(mean(before))), Math.abs(cast(mean(after)))];
	assert.ok(is < was * 0.45, `cast ${was.toFixed(1)} to ${is.toFixed(1)}`);
	assert.ok(spread(after) > spread(before) * 1.15, `range ${spread(before).toFixed(0)} to ${spread(after).toFixed(0)}`);
	const [r, g, b] = after.at(CARD.x, CARD.y);
	return `cast ${was.toFixed(1)} to ${is.toFixed(1)}, the card is ${r} ${g} ${b}`;
});

await step("it is an ordinary grade that can be changed, switched off and undone", async () => {
	const [effect] = (await clipOf(clip.id)).effects;
	const auto = await frame(1);
	await callTool("update_effect", { elementId: clip.id, effectId: effect.id, params: { exposure: 1.5 } });
	assert.ok(mean(await frame(1))[1] > mean(auto)[1] + 15, "brighter");
	await callTool("update_effect", { elementId: clip.id, effectId: effect.id, enabled: false });
	near(difference(await frame(1), before), 0, 0.5, "switched off");
	await callTool("undo");
	await callTool("undo");
	near(difference(await frame(1), auto), 0, 0.5, "undone");
	await callTool("undo");
	near(difference(await frame(1), before), 0, 0.5, "and the grade itself");
	await assert.rejects(callTool("update_effect", { elementId: clip.id, effectId: "nothing", params: { exposure: 1 } }));
});

await step("clicking something grey in the picture sets the white balance", async () => {
	await callTool("press", { action: "workspace-color", elementIds: [clip.id] });
	const deck = window.getByTestId("color-deck");
	await deck.waitFor({ timeout: 10_000 });
	await deck.getByText("Color", { exact: true }).first().click();
	await deck.getByRole("button", { name: "Pick a grey spot" }).click();
	await window.getByTestId("pick-white-balance").waitFor({ timeout: 5000 });
	await shot("picker");
	// The stage is wider than the picture, which sits in its middle.
	const stage = await window.getByLabel("Preview canvas").boundingBox();
	const width = Math.min(stage.width, (stage.height * W) / H);
	const box = { x: stage.x + (stage.width - width) / 2, y: stage.y + (stage.height - (width * H) / W) / 2, width, height: (width * H) / W };
	await window.mouse.click(box.x + box.width * CARD.x, box.y + box.height * CARD.y);
	await window.getByTestId("pick-white-balance").waitFor({ state: "detached", timeout: 15_000 });
	const [r, g, b] = (await frame(1, "picked")).at(CARD.x, CARD.y);
	const was = before.at(CARD.x, CARD.y);
	assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 10, `the card is grey: ${r} ${g} ${b}, before ${was}`);
	return `${was} to ${r},${g},${b}`;
});

await step("Escape stops picking and changes nothing", async () => {
	const picture = await frame(1);
	await window.getByTestId("color-deck").getByRole("button", { name: "Pick a grey spot" }).click();
	await window.getByTestId("pick-white-balance").waitFor({ timeout: 5000 });
	await window.keyboard.press("Escape");
	await window.getByTestId("pick-white-balance").waitFor({ state: "detached", timeout: 5000 });
	near(difference(picture, await frame(1)), 0, 0.3, "the picture");
});

await step("the Auto and Match buttons work by hand", async () => {
	const deck = window.getByTestId("color-deck");
	// The curves have a Reset of their own; the one for the whole grade comes first, in the bar.
	await deck.getByRole("button", { name: "Reset", exact: true }).first().click();
	near(difference(await frame(1), before), 0, 0.6, "reset");
	await deck.getByRole("button", { name: "Auto", exact: true }).click();
	await window.waitForFunction(() => ![...document.querySelectorAll("[data-testid=color-deck] button")].some((button) => button.textContent.startsWith("Stop")), null, { timeout: 30_000 });
	await window.waitForTimeout(300);
	assert.ok(Math.abs(cast(mean(await frame(1)))) < Math.abs(cast(mean(before))) * 0.45, "Auto");
	await deck.getByRole("button", { name: "Match", exact: true }).click();
	await window.getByLabel("Match the look of another clip").waitFor({ timeout: 5000 });
	await shot("match");
	await window.keyboard.press("Escape");
	await callTool("press", { action: "workspace-edit" });
});

await step("a clip is matched to another one, and to a file", async () => {
	await clear();
	const good = await callTool("add_clip", { mediaId: media.good, start: 0 });
	const off = await callTool("add_clip", { mediaId: media.warm, start: 1.5 });
	const [target, wrong] = [await frame(0.5), await frame(2.5)];
	const was = difference(target, wrong);
	await callTool("match_color", { elementIds: [off.id], referenceId: good.id });
	const matched = await frame(2.5, "matched");
	const is = difference(target, matched);
	assert.ok(is < was * 0.4, `difference ${was.toFixed(1)} to ${is.toFixed(1)}`);
	await callTool("undo");
	near(difference(await frame(2.5), wrong), 0, 0.5, "undo");
	await callTool("match_color", { elementIds: [off.id], referenceMediaId: media.good, strength: 50 });
	const half = difference(target, await frame(2.5));
	assert.ok(half < was && half > is, `half strength lies in between: ${is.toFixed(1)}, ${half.toFixed(1)}, ${was.toFixed(1)}`);
	return `${was.toFixed(1)} to ${is.toFixed(1)}`;
});

await step("a grade goes to every clip cut from the same file, and only those", async () => {
	await clear();
	const first = await callTool("add_clip", { mediaId: media.warm, start: 0, duration: 1 });
	const second = await callTool("add_clip", { mediaId: media.warm, start: 1, duration: 1, sourceStart: 1 });
	const other = await callTool("add_clip", { mediaId: media.good, start: 2, duration: 1 });
	const untouched = await frame(2.5);
	await callTool("add_effect", { elementId: first.id, effect: "grade-basic", params: { exposure: 0.8, saturation: 0 } });
	await callTool("add_effect", { elementId: second.id, effect: "gaussian-blur" }).catch(() => {});
	assert.equal((await callTool("copy_grade", { fromId: first.id })).clipsChanged, 1);
	const { effects } = await clipOf(second.id);
	assert.ok(effects.some(({ type }) => type === "grade-basic"), JSON.stringify(effects));
	near(difference(await frame(2.5), untouched), 0, 0.3, "another file stays");
	assert.equal((await clipOf(other.id)).effects?.length ?? 0, 0);
	const [r, , b] = (await frame(1.5)).at(CARD.x, CARD.y);
	near(r, b, 3, "the second clip lost its colour too");
});

await step("smooth skin is in the effects and runs", async () => {
	const found = await callTool("find_effects", { query: "skin" });
	assert.ok(JSON.stringify(found).includes("smooth-skin"), JSON.stringify(found).slice(0, 200));
	await clear();
	const face = await callTool("add_clip", { mediaId: media.walk });
	const plain = await frame(1);
	await callTool("add_effect", { elementId: face.id, effect: "smooth-skin", params: { strength: 100 } });
	const smooth = await frame(1, "skin");
	assert.ok(difference(plain, smooth) < 1.5, "a grey wall and a shirt keep their look");
});

let wide;
await step("a 9:16 copy follows the person who walks through", async () => {
	await clear();
	await callTool("add_clip", { mediaId: media.walk });
	await callTool("add_text", { text: "Hello", start: 0, duration: 3, y: 150, fontSize: 12 });
	wide = await frame(1.5, "wide");
	const result = await callTool("reframe_timeline", { shape: "9:16" });
	assert.ok(result.height > result.width && Math.abs(result.width / result.height - 9 / 16) < 0.01, `${result.width} x ${result.height}`);
	assert.equal(result.clipsNotRead, undefined);
	assert.ok(result.clipsFollowingSomething >= 1, JSON.stringify({ ...result, timeline: undefined }));
	const places = [];
	for (const time of [0.3, 1, 1.5, 2, 2.7]) {
		const { data, info } = await frame(time, `tall-${time}`);
		assert.ok(info.height > info.width, "the picture is upright");
		let [sum, count, dark] = [0, 0, 0];
		for (let i = 0, p = 0; i < data.length; i += 3, p++) {
			if (Math.max(data[i], data[i + 1], data[i + 2]) < 12) dark++;
			if (!isRed(data[i], data[i + 1], data[i + 2])) continue;
			sum += (p % info.width) / info.width;
			count++;
		}
		assert.ok(count > 200, `the person is in view at ${time} s`);
		assert.ok(dark < (data.length / 3) * 0.02, `no black bars at ${time} s`);
		places.push(sum / count);
	}
	assert.ok(places.every((x) => x > 0.2 && x < 0.8), `the person stays inside: ${places.map((x) => x.toFixed(2))}`);
	await shot("reframed");
	return `${result.width} x ${result.height}, person at ${places.map((x) => x.toFixed(2)).join(" ")}`;
});

await step("the copy exports upright", async () => {
	const file = path.join(out, "tall.mp4");
	await callTool("export_video", { path: file, quality: "medium" });
	const [width, height] = ffprobe("-select_streams", "v", "-show_entries", "stream=width,height", "-of", "csv=p=0", file).trim().split(",").map(Number);
	assert.ok(Math.abs(width / height - 9 / 16) < 0.01, `${width} x ${height}`);
});

await step("the original is untouched, and each keeps its own shape after reopening", async () => {
	const { timelines } = await callTool("get_timeline");
	await callTool("open_timeline", { back: true }).catch(async () => {
		const main = timelines?.find(({ isMain, name }) => isMain ?? !name.includes("9:16"));
		await callTool("open_timeline", { timelineId: main.id });
	});
	const back = await frame(1.5);
	assert.equal(back.info.width > back.info.height, true, "wide again");
	near(difference(back, wide), 0, 0.5, "the same picture");
	const { id } = (await callTool("list_projects")).find(({ name }) => name === "Color");
	await callTool("close_project");
	await callTool("open_project", { projectId: id });
	near(difference(await frame(1.5), wide), 0, 0.5, "after reopening");
	const tall = (await callTool("get_timeline")).timelines.find(({ name }) => name.includes("9:16"));
	await callTool("open_timeline", { timelineId: tall.id });
	const upright = await frame(1.5);
	assert.ok(upright.info.height > upright.info.width, "the copy is still upright");
});

await step("the panel for it opens by hand", async () => {
	await window.getByLabel("Change shape").click();
	await window.getByLabel("Make a copy in another shape").last().waitFor({ timeout: 5000 });
	await shot("reframe-panel");
	await window.keyboard.press("Escape");
});

await finish();
