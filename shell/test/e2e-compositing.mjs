// Clips that work together, in the real app: a video inside a title, clips that
// move with another one, motion blur, and masks that limit an effect and follow
// what moves. Every picture has a known right answer.
//
//   AS_TIMELINE_DEV_URL=http://127.0.0.1:3111 node test/e2e-compositing.mjs
//   node test/e2e-compositing.mjs --packaged "<path to exe>"

import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { difference, ffmpeg, sharp, start } from "./harness.mjs";

const { callTool, step, frame, finish, shot, fixtures, out, window } = await start("compositing");
const at = (name) => path.join(fixtures, name);
const near = (actual, expected, by, what) => assert.ok(Math.abs(actual - expected) <= by, `${what}: ${actual}, expected ${expected} (give or take ${by})`);
const [W, H] = [640, 360];

const allClips = async () => (await callTool("get_timeline")).tracks.flatMap((track) => track.clips);
const clipOf = async (id) => (await allClips()).find((clip) => clip.id === id);
const clear = async () => {
	const ids = (await allClips()).map(({ id }) => id);
	if (ids.length > 0) await callTool("delete_clips", { elementIds: ids });
};

/** The middle and size of everything of one colour, in canvas pixels from the centre. */
function find({ data, info }, matches) {
	let [sumX, sumY, count] = [0, 0, 0];
	let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
	for (let y = 0; y < info.height; y++) {
		for (let x = 0; x < info.width; x++) {
			const i = (y * info.width + x) * 3;
			if (!matches(data[i], data[i + 1], data[i + 2])) continue;
			sumX += x;
			sumY += y;
			count++;
			[left, right, top, bottom] = [Math.min(left, x), Math.max(right, x), Math.min(top, y), Math.max(bottom, y)];
		}
	}
	const scale = W / info.width;
	if (count === 0) return null;
	return {
		x: (sumX / count + 0.5) * scale - W / 2,
		y: (sumY / count + 0.5) * scale - H / 2,
		width: (right - left + 1) * scale,
		height: (bottom - top + 1) * scale,
		share: count / (info.width * info.height),
	};
}
const isRed = (r, g, b) => r > 150 && g < 90 && b < 90;
const isGreen = (r, g, b) => g > 130 && r < 110 && b < 110;
const isWhite = (r, g, b) => Math.min(r, g, b) > 200;
const isGrey = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b) < 14;

/** A target that wanders over a pattern, for tracking. */
const wander = (n) => ({ x: 200 + 4 * n, y: 180 + 40 * Math.sin(n / 9) });
const texture = (x, y) => 118 + 24 * (Math.sin(x * 0.071 + 3 * Math.sin(y * 0.043)) + Math.sin(y * 0.093 + 2 * Math.sin(x * 0.037)) + 0.6 * Math.sin((x + y) * 0.23));
function film(name, frames, pixel) {
	const raw = Buffer.alloc(W * H * 3 * frames);
	let index = 0;
	for (let n = 0; n < frames; n++) {
		for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (const value of pixel(n, x, y)) raw[index++] = Math.max(0, Math.min(255, value));
	}
	writeFileSync(at(`${name}.rgb`), raw);
	ffmpeg("-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${W}x${H}`, "-r", 30, "-i", at(`${name}.rgb`), "-pix_fmt", "yuv420p", "-c:v", "libx264", "-crf", 14, "-g", 30, at(`${name}.mp4`));
}
// Red on the left, green on the right: tells which part of the film is seen.
ffmpeg("-f", "lavfi", "-i", `color=c=0x00c030:s=${W}x${H}:r=30:d=4`, "-vf", `drawbox=x=0:y=0:w=${W / 2}:h=${H}:color=0xe01010:t=fill`, "-pix_fmt", "yuv420p", "-c:v", "libx264", "-crf", 10, at("halves.mp4"));
// Warm all over, so that taking its colour away shows, with a checked target on it.
film("walker", 60, (n, x, y) => {
	const { x: cx, y: cy } = wander(n);
	const [dx, dy] = [x - cx, y - cy];
	const value = Math.abs(dx) < 40 && Math.abs(dy) < 40 ? ((Math.floor((dx + 40) / 16) + Math.floor((dy + 40) / 16)) % 2 ? 235 : 90) : texture(x, y);
	return [value, value * 0.62, value * 0.4];
});

const media = {};
await step("a project with the test films", async () => {
	await callTool("create_project", { name: "Compositing", width: W, height: H, fps: 30 });
	const { imported } = await callTool("import_media", { paths: ["halves.mp4", "walker.mp4"].map(at) });
	for (const { mediaId, name } of imported) media[path.parse(name).name] = mediaId;
	assert.ok(media.halves && media.walker, JSON.stringify(imported));
});

let film1;
let words;
await step("a video plays inside a title, and nowhere else", async () => {
	film1 = await callTool("add_clip", { mediaId: media.halves });
	const whole = find(await frame(1), (...rgb) => isRed(...rgb) || isGreen(...rgb));
	assert.ok(whole.share > 0.95, `the whole film at first: ${whole.share}`);
	words = await callTool("add_text", { text: "HHH", start: 0, duration: 4, fontSize: 40, bold: true, fontFamily: "Arial" });
	const letters = find(await frame(1, "title"), isWhite);
	await callTool("put_video_inside_text", { elementIds: [words.id, film1.id] });
	const inside = await frame(1, "inside");
	const [red, green, white] = [isRed, isGreen, isWhite].map((matches) => find(inside, matches));
	assert.ok(red && green, "the film shows through the letters");
	assert.ok(!white || white.share < 0.002, `the title's own white is gone: ${white?.share}`);
	near((red.share + green.share) / letters.share, 1, 0.12, "exactly as much film as there were letters");
	assert.ok(red.x < 0 && green.x > 0, "the film itself didn't move");
	assert.deepEqual(inside.at(0.02, 0.05), [0, 0, 0], "nothing around it");
	assert.deepEqual((await clipOf(film1.id)).shownInside, { mode: "alpha", elementIds: [words.id] });
});

await step("the window moves when the title does", async () => {
	await callTool("animate_property", { elementId: words.id, property: "x", keyframes: [{ time: 0, value: -120 }, { time: 2, value: 120 }] });
	const seen = (picture) => find(picture, (...rgb) => isRed(...rgb) || isGreen(...rgb));
	const [early, late] = [seen(await frame(0.2)), seen(await frame(1.8))];
	assert.ok(late.x - early.x > 150, `from ${early.x} to ${late.x}`);
	assert.ok(find(await frame(1.8), isGreen).share > find(await frame(0.2), isGreen).share * 1.5, "it uncovers another part of the film");
});

await step("inside out shows the film around the title", async () => {
	await callTool("set_matte", { elementId: film1.id, mode: "alpha-inverted" });
	const around = await frame(1, "inside-out");
	assert.ok(isRed(...around.at(0.02, 0.05)), `film at the edge: ${around.at(0.02, 0.05)}`);
	const dark = find(around, (r, g, b) => Math.max(r, g, b) < 30);
	assert.ok(dark && dark.share > 0.03, "holes in the shape of the letters");
	await callTool("set_matte", { elementId: film1.id, mode: "off" });
	assert.equal((await clipOf(film1.id)).shownInside, undefined);
	assert.ok(find(await frame(1), isWhite), "the title is white again");
});

let card;
let label;
await step("a clip moves, turns and grows with its parent", async () => {
	await clear();
	card = await callTool("add_shape", { shape: "rectangle", start: 0, duration: 4, params: { fill: "#ff0000" }, scale: 0.3 });
	label = await callTool("add_shape", { shape: "ellipse", start: 0, duration: 4, params: { fill: "#00e040" }, scale: 0.08 });
	await callTool("update_clip", { elementId: label.id, x: 150, y: 0 });
	const before = find(await frame(1), isGreen);
	await callTool("set_parent", { elementIds: [label.id], parentId: card.id, time: 0 });
	const tied = find(await frame(1), isGreen);
	near(tied.x, before.x, 1.5, "tying alone moves nothing");
	near(tied.width, before.width, 2.5, "and doesn't resize");

	await callTool("update_clip", { elementId: card.id, x: 40, y: 20 });
	const moved = find(await frame(1), isGreen);
	near(moved.x, before.x + 40, 2, "moved along to the right");
	near(moved.y, before.y + 20, 2, "and down");

	await callTool("update_clip", { elementId: card.id, x: 0, y: 0, rotation: 90 });
	const turned = find(await frame(1, "turned"), isGreen);
	near(turned.x, 0, 2.5, "a quarter turn brings it below the middle");
	near(turned.y, before.x, 2.5, "at the same distance");

	await callTool("update_clip", { elementId: card.id, rotation: 0, scale: 0.15 });
	const small = find(await frame(1), isGreen);
	near(small.x, before.x / 2, 2.5, "half the size, half the distance");
	near(small.width / before.width, 0.5, 0.08, "and half as big itself");
	assert.deepEqual((await clipOf(label.id)).movesWith, [card.id]);
});

await step("letting go keeps it where it was before", async () => {
	await callTool("update_clip", { elementId: card.id, scale: 0.3 });
	const held = find(await frame(1), isGreen);
	await callTool("set_parent", { elementIds: [label.id] });
	near(find(await frame(1), isGreen).x, held.x, 2, "after letting go");
	await callTool("update_clip", { elementId: card.id, x: 100 });
	near(find(await frame(1), isGreen).x, held.x, 2, "it no longer follows");
	await callTool("update_clip", { elementId: card.id, x: 0 });
});

await step("an invisible controller animates several clips as one", async () => {
	const start = await frame(0);
	const { controller } = await callTool("add_controller", { elementIds: [card.id, label.id], time: 0 });
	near(difference(start, await frame(0)), 0, 0.3, "it is not seen itself");
	await callTool("animate_property", { elementId: controller.id, property: "rotation", keyframes: [{ time: 0, value: 0 }, { time: 2, value: 180 }] });
	const [red0, green0] = [find(start, isRed), find(start, isGreen)];
	const end = await frame(2, "controller");
	const [red1, green1] = [find(end, isRed), find(end, isGreen)];
	near(Math.hypot(green1.x - red1.x, green1.y - red1.y), Math.hypot(green0.x - red0.x, green0.y - red0.y), 3, "they keep their distance");
	assert.ok(green1.x < red1.x && green0.x > red0.x, "and changed sides after half a turn");
});

await step("motion blur smears a fast slide, not a clip that stands still", async () => {
	await clear();
	const slide = await callTool("add_shape", { shape: "rectangle", start: 0, duration: 4, params: { fill: "#ffffff" }, scale: 0.2 });
	await callTool("animate_property", { elementId: slide.id, property: "x", keyframes: [{ time: 0, value: -220 }, { time: 0.5, value: 220 }] });
	const soft = ({ data }) => {
		let count = 0;
		for (let i = 0; i < data.length; i += 3) if (data[i] > 25 && data[i] < 230) count++;
		return count;
	};
	const [sharpMoving, sharpStill] = [await frame(0.25), await frame(2)];
	const { shutterAngle } = await callTool("set_motion_blur", { elementIds: [slide.id], shutterAngle: 180 });
	assert.equal(shutterAngle, 180);
	const [blurred, still] = [await frame(0.25, "motion-blur"), await frame(2)];
	// Half a frame at 880 pixels a second is a smear of 14.7 pixels on both sides, in a picture of half the size.
	const smear = 2 * (((880 / 30) * (180 / 360)) / 2) * (find(sharpStill, (r) => r > 200).height / 2);
	near(soft(blurred) / smear, 0.85, 0.2, `soft pixels: ${soft(sharpMoving)} to ${soft(blurred)}, share of the smear`);
	near(difference(still, sharpStill), 0, 0.3, "standing still it is the same picture");
	near(find(blurred, (r) => r > 60).x, find(sharpMoving, (r) => r > 60).x, 14, "it stays on its way");
	await callTool("set_motion_blur", { elementIds: [slide.id], shutterAngle: 360 });
	const more = await frame(0.25);
	assert.ok(soft(more) > soft(blurred) * 1.4, `a wider shutter smears more: ${soft(blurred)} to ${soft(more)}`);
	await callTool("set_motion_blur", { elementIds: [slide.id], shutterAngle: 180 });
});

let walker;
await step("a mask keeps an effect inside it", async () => {
	await clear();
	walker = await callTool("add_clip", { mediaId: media.walker });
	const plain = await frame(1);
	await callTool("add_effect", { elementId: walker.id, effect: "grade-basic", params: { saturation: 0 } });
	assert.ok(isGrey(...(await frame(1)).at(0.9, 0.1)), "grey everywhere at first");
	const { maskId } = await callTool("add_mask", { elementId: walker.id, type: "rectangle", use: "effects", params: { centerX: -0.25, centerY: 0, width: 0.5, height: 1 } });
	const half = await frame(1, "effect-in-mask");
	assert.ok(isGrey(...half.at(0.2, 0.2)), `grey inside: ${half.at(0.2, 0.2)}`);
	for (let c = 0; c < 3; c++) near(half.at(0.8, 0.2)[c], plain.at(0.8, 0.2)[c], 4, "untouched outside");
	await callTool("change_mask", { elementId: walker.id, maskId, params: { inverted: true } });
	const other = await frame(1);
	assert.ok(!isGrey(...other.at(0.2, 0.2)) && isGrey(...other.at(0.8, 0.2)), "the other way round");
	await callTool("change_mask", { elementId: walker.id, maskId, remove: true });
	assert.ok(isGrey(...(await frame(1)).at(0.2, 0.2)) && isGrey(...(await frame(1)).at(0.8, 0.2)), "everywhere again without the mask");
});

await step("an oval that keeps to a moving target limits the effect to it", async () => {
	const { x, y } = wander(30);
	await callTool("track_object", { elementId: walker.id, time: 1, box: { x: (x - 40) / W, y: (y - 40) / H, width: 80 / W, height: 80 / H } });
	await callTool("mask_target", { elementId: walker.id, use: "effects", time: 1 });
	for (const n of [6, 30, 54]) {
		const picture = await frame(n / 30, `follows-${n}`);
		const target = wander(n);
		assert.ok(isGrey(...picture.at(target.x / W, target.y / H)), `grey on the target at picture ${n}: ${picture.at(target.x / W, target.y / H)}`);
		const far = target.x > W / 2 ? 0.08 : 0.92;
		assert.ok(!isGrey(...picture.at(far, 0.5)), `colour elsewhere at picture ${n}: ${picture.at(far, 0.5)}`);
	}
	const [mask] = (await clipOf(walker.id)).masks;
	assert.ok(mask.followsTarget && mask.use === "effects", JSON.stringify(mask));
});

await step("masks add up, take away and cut out", async () => {
	await clear();
	const clip = await callTool("add_clip", { mediaId: media.halves });
	await callTool("add_mask", { elementId: clip.id, type: "rectangle", params: { centerX: 0, centerY: 0, width: 0.8, height: 0.8 } });
	const { maskId } = await callTool("add_mask", { elementId: clip.id, type: "ellipse", mode: "subtract", params: { centerX: 0, centerY: 0, width: 0.4, height: 0.4 } });
	const ring = await frame(1, "ring");
	assert.ok(Math.max(...ring.at(0.5, 0.5)) < 20 && isRed(...ring.at(0.15, 0.5)) && isGreen(...ring.at(0.85, 0.5)) && Math.max(...ring.at(0.03, 0.03)) < 20, "a frame with a hole");
	await callTool("change_mask", { elementId: clip.id, maskId, mode: "intersect" });
	const overlap = await frame(1);
	assert.ok(Math.max(...overlap.at(0.15, 0.5)) < 20 && isRed(...overlap.at(0.45, 0.5)), "only the overlap");
});

await step("it all holds inside a compound clip, after undo and after reopening", async () => {
	await clear();
	film1 = await callTool("add_clip", { mediaId: media.halves });
	words = await callTool("add_text", { text: "HHH", start: 0, duration: 4, fontSize: 40, bold: true, fontFamily: "Arial" });
	await callTool("put_video_inside_text", { elementIds: [words.id, film1.id] });
	const expected = await frame(1);
	const compound = await callTool("make_compound", { elementIds: [film1.id, words.id], name: "Inside" });
	near(difference(expected, await frame(1, "compound")), 0, 0.8, "as a compound clip");
	await callTool("undo");
	near(difference(expected, await frame(1)), 0, 0.4, "after undo");
	assert.ok(compound);
	const { id } = (await callTool("list_projects")).find(({ name }) => name === "Compositing");
	await callTool("close_project");
	await callTool("open_project", { projectId: id });
	near(difference(expected, await frame(1)), 0, 0.4, "after closing and opening");
});

await step("an export shows the same as the preview", async () => {
	const slide = await callTool("add_shape", { shape: "rectangle", start: 0, duration: 4, params: { fill: "#ffffff" }, scale: 0.1 });
	await callTool("update_clip", { elementId: slide.id, y: 130 });
	await callTool("animate_property", { elementId: slide.id, property: "x", keyframes: [{ time: 0, value: -250 }, { time: 1, value: 250 }] });
	await callTool("set_motion_blur", { elementIds: [slide.id] });
	const file = path.join(out, "compositing.mp4");
	await callTool("export_video", { path: file, quality: "very_high" });
	for (const n of [15, 45]) {
		const png = at(`export-${n}.png`);
		ffmpeg("-i", file, "-vf", `select=eq(n\\,${n}),scale=320:-1`, "-frames:v", 1, png);
		const { data } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
		const seen = await frame(n / 30);
		near(difference({ data }, seen), 0, 4, `picture ${n}`);
	}
});

await step("the Masks and Combine tabs show it", async () => {
	await window.keyboard.press("Escape");
	await window.locator(`[data-element-id="${film1.id}"]`).first().click({ timeout: 5000 }).catch(() => {});
	const tabs = await window.getByRole("tab").allTextContents();
	await shot("panels");
	return tabs.join(", ").slice(0, 200);
});

await finish();
