// The trims and clip tools: slip, slide, roll, freeze frames, copied settings,
// other footage in a clip, locked tracks, links, nudging, gaps and labels. The
// film gets brighter all the time, so any picture tells which moment it shows.

import assert from "node:assert/strict";
import path from "node:path";
import { difference, ffmpeg, sharp, start } from "./harness.mjs";

const { window, callTool, step, frame, finish, shot, out, fixtures } = await start("editing");
const film = path.join(fixtures, "ramp.mp4");
const other = path.join(fixtures, "other.mp4");
ffmpeg(
	"-f", "lavfi", "-i", "nullsrc=s=640x360:r=30:d=9,format=gray,geq=lum='20+T*24'", "-f", "lavfi", "-i", "sine=f=440:d=9",
	"-c:v", "libx264", "-crf", 10, "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", film,
);
ffmpeg("-f", "lavfi", "-i", "color=c=0x2040c0:s=640x360:r=30:d=1", "-c:v", "libx264", "-pix_fmt", "yuv420p", other);

const near = (actual, wanted, within, what) => assert.ok(Math.abs(actual - wanted) <= within, `${what}: ${actual}, wanted ${wanted}`);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const timeline = () => callTool("get_timeline");
const clip = async (id) => (await timeline()).tracks.flatMap(({ clips }) => clips).find((one) => one.id === id);
const span = async (id) => {
	const { start, end } = await clip(id);
	return [start, end].map((time) => Math.round(time * 100) / 100);
};
const undo = () => callTool("undo");
const press = async (key) => {
	await window.evaluate(() => document.activeElement?.blur?.());
	await window.keyboard.press(key);
};
/** The moment of the film the edit shows, in seconds. */
const momentAt = async (time) => ((await frame(time)).at(0.5, 0.5)[1] - first) / perSecond;
const boxOf = (id) => window.locator(`[data-element-id="${id}"]`).first().boundingBox();
/** Drags from a place on the timeline by seconds, with keys held. */
async function drag({ x, y, seconds, scale, keys = [], look }) {
	await window.mouse.move(x, y);
	for (const key of keys) await window.keyboard.down(key);
	await window.mouse.move(x + 1, y);
	await window.mouse.down();
	for (let at = 1; at <= 12; at++) await window.mouse.move(x + (seconds * scale * at) / 12, y);
	const seen = await look?.();
	await window.mouse.up();
	for (const key of keys) await window.keyboard.up(key);
	return seen;
}

await callTool("create_project", { name: "Editing", width: 640, height: 360, fps: 30 });
const { imported } = await callTool("import_media", { paths: [film, other] });
const [filmId, otherId] = imported.map(({ mediaId }) => mediaId);
const ids = [];
for (const from of [1, 3, 5]) ids.push((await callTool("place_media", { mediaId: filmId, from, to: from + 2, mode: "append" })).id);
const [a, b, c] = ids;
await window.getByTestId("library").waitFor();
await callTool("press", { action: "timeline-zoom-fit" });
await pause(800);
const early = (await frame(0.5)).at(0.5, 0.5)[1];
const late = (await frame(5.5)).at(0.5, 0.5)[1];
const perSecond = (late - early) / 5;
const first = early - 1.5 * perSecond;

await step("slip changes what a clip shows and nothing else, and stops at the file's end", async () => {
	near(await momentAt(3), 4, 0.15, "before");
	assert.equal((await callTool("slip_clip", { elementId: b, seconds: 1 })).movedBy, 1);
	assert.deepEqual(await span(b), [2, 4]);
	near(await momentAt(3), 5, 0.15, "slipped");
	near(await momentAt(1), 2, 0.15, "the clip before");
	near((await callTool("slip_clip", { elementId: b, seconds: 50 })).movedBy, 3, 0.05, "stops at the end");
	await undo();
	await undo();
	near(await momentAt(3), 4, 0.15, "undone");
});

await step("slide and roll move cuts without moving the rest", async () => {
	near((await callTool("slide_clip", { elementId: b, seconds: 0.5 })).movedBy, 0.5, 0.001, "slid");
	assert.deepEqual([await span(a), await span(b), await span(c)], [[0, 2.5], [2.5, 4.5], [4.5, 6]]);
	near(await momentAt(5), 6, 0.15, "the last clip still shows the same moments");
	await undo();
	near((await callTool("roll_cut", { elementId: a, edge: "end", seconds: -0.5 })).movedBy, -0.5, 0.001, "rolled");
	assert.deepEqual([await span(a), await span(b), await span(c)], [[0, 1.5], [1.5, 4], [4, 6]]);
	near(await momentAt(3), 4, 0.15, "the footage stays under the playhead");
	await undo();
});

const scaleOf = async () => {
	const [one, two] = [await boxOf(a), await boxOf(c)];
	return (two.x - one.x) / 4;
};

await step("Alt drags the footage, with the picture along", async () => {
	const [box, scale] = [await boxOf(b), await scaleOf()];
	await callTool("set_playhead", { time: 3 });
	const canvas = window.locator("canvas").first();
	const before = await canvas.screenshot();
	const during = await drag({
		x: box.x + box.width / 2, y: box.y + box.height / 2, seconds: -1, scale, keys: ["Alt", "Shift"],
		look: async () => {
			await pause(500);
			await shot("01-slip");
			return canvas.screenshot();
		},
	});
	assert.notDeepEqual(before, during, "the preview didn't follow");
	const { sourceStart, start } = await clip(b);
	near(start, 2, 0.001, "place");
	assert.ok(Math.abs(sourceStart - 3) > 0.7, `starts at ${sourceStart} in the file`);
	await press("Control+z");
	near((await clip(b)).sourceStart, 3, 0.001, "one undo step");
});

await step("Alt on a cut rolls it, Ctrl+Alt slides the clip", async () => {
	const [box, scale] = [await boxOf(b), await scaleOf()];
	const y = box.y + box.height / 2;
	await window.mouse.click(box.x + box.width / 2, y);
	await drag({ x: box.x + 3, y, seconds: 0.6, scale, keys: ["Alt", "Shift"] });
	const [, end] = await span(a);
	near(end, 2.6, 0.15, "rolled");
	assert.equal((await span(b))[0], end);
	assert.deepEqual(await span(c), [4, 6]);
	await press("Control+z");
	await drag({ x: box.x + box.width / 2, y, seconds: 0.6, scale, keys: ["Control", "Alt", "Shift"] });
	near((await span(b))[0], 2.6, 0.15, "slid");
	near((await span(b))[1] - (await span(b))[0], 2, 0.011, "same length");
	assert.equal((await span(a))[1], (await span(b))[0]);
	assert.equal((await span(c))[1], 6);
	await press("Control+z");
	assert.deepEqual(await span(b), [2, 4]);
});

await step("a freeze frame stands still, is silent, and is exported that way", async () => {
	const { still, timeline: after } = await callTool("freeze_frame", { time: 1, seconds: 2 });
	assert.deepEqual([still.start, still.end, still.isStill], [1, 3, true]);
	assert.equal(after.project.duration, 8);
	const pictures = [await frame(1.05), await frame(2), await frame(2.9)];
	assert.ok(difference(pictures[0], pictures[1]) < 0.6 && difference(pictures[0], pictures[2]) < 0.6, "it moves");
	near(await momentAt(2), 2, 0.1, "the frame that was asked for");
	near(await momentAt(3.5), 2.5, 0.15, "goes on after it");
	const file = path.join(out, "freeze.mp4");
	await callTool("export_video", { path: file, overwrite: true });
	const level = async (time) => {
		const png = path.join(out, `freeze-${time}.png`);
		ffmpeg("-ss", time, "-i", file, "-frames:v", 1, png);
		return (await sharp(png).stats()).channels[1].mean;
	};
	near(await level(1.1), await level(2.8), 0.8, "still in the file");
	assert.ok((await level(4)) - (await level(2.8)) > perSecond * 0.7, "moves on in the file");
	const { loudness } = await callTool("listen", { start: 1.2, end: 2.8 });
	assert.ok(loudness.truePeakDb < -60, JSON.stringify(loudness));
	await undo();
	assert.deepEqual(await span(c), [4, 6]);
});

await step("settings go from one clip to others, by tool and by keys", async () => {
	await callTool("update_clip", { elementId: a, opacity: 0.5, rotation: 20 });
	await callTool("add_effect", { elementId: a, effect: "blur" });
	const { clipsChanged } = await callTool("copy_clip_settings", { fromId: a, toIds: [b], groups: ["effects"] });
	assert.equal(clipsChanged, 1);
	assert.equal((await clip(b)).effects.length, 1);
	assert.notEqual((await clip(b)).rotation, 20);
	await callTool("select_clips", { elementIds: [a] });
	await press("Control+c");
	await callTool("select_clips", { elementIds: [c] });
	await press("Control+Alt+v");
	const pasted = await clip(c);
	assert.deepEqual([pasted.rotation, pasted.opacity, pasted.effects.length], [20, 0.5, 1]);
	assert.deepEqual([pasted.start, pasted.end, pasted.sourceStart], [4, 6, 5]);
	await undo();
	assert.equal((await clip(c)).effects, undefined);
});

await step("the paste dialog opens from the menu, and the timeline works after Escape", async () => {
	const box = await boxOf(b);
	await window.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: "right" });
	await window.getByRole("menuitem", { name: "Choose settings to paste…" }).click();
	const dialog = window.getByRole("dialog", { name: "Paste settings" });
	await dialog.waitFor();
	await shot("02-paste-settings");
	await window.keyboard.press("Escape");
	await dialog.waitFor({ state: "detached" });
	await pause(300);
	const next = await boxOf(c);
	await window.mouse.click(next.x + next.width / 2, next.y + next.height / 2);
	assert.deepEqual((await timeline()).selected, [c]);
});

await step("other footage goes into a clip and keeps its settings", async () => {
	const { clip: replaced, note } = await callTool("replace_clip", { elementId: a, mediaId: otherId });
	assert.equal(replaced.mediaId, otherId);
	assert.deepEqual([replaced.rotation, replaced.effects.length, replaced.duration], [20, 1, 1]);
	assert.match(note, /shorter/);
	const box = await boxOf(b);
	await window.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: "right" });
	await window.getByRole("menuitem", { name: "Replace clip…" }).click();
	await window.getByRole("dialog", { name: "Replace clip" }).waitFor();
	await shot("03-replace-clip");
	await window.keyboard.press("Escape");
	await undo();
	assert.deepEqual(await span(a), [0, 2]);
});

await step("a locked track can't be changed by hand or by an agent", async () => {
	const main = (await timeline()).tracks.find(({ clips }) => clips.some(({ id }) => id === a));
	await window.getByRole("button", { name: /^Lock Main/ }).click();
	assert.equal((await timeline()).tracks.find(({ id }) => id === main.id).locked, true);
	await assert.rejects(callTool("delete_clips", { elementIds: [a] }), /locked/);
	await assert.rejects(callTool("update_clip", { elementId: a, opacity: 1 }), /locked/);
	const box = await boxOf(b);
	await window.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
	assert.deepEqual((await timeline()).selected, []);
	await drag({ x: box.x + box.width / 2, y: box.y + box.height / 2, seconds: 3, scale: await scaleOf() });
	assert.deepEqual([await span(a), await span(b), await span(c)], [[0, 2], [2, 4], [4, 6]]);
	await shot("04-locked");
	const title = await callTool("add_text", { text: "Free", start: 0, duration: 2 });
	assert.equal((await clip(title.id)).text, "Free");
	await undo();
	await window.getByRole("button", { name: /^Unlock Main/ }).click();
	assert.equal((await timeline()).tracks.find(({ id }) => id === main.id).locked, undefined);
});

await step("linked clips are picked, moved and cut together; Alt-click picks one", async () => {
	const texts = [];
	for (const [index, text] of ["One", "Two"].entries()) texts.push((await callTool("add_text", { text, start: 1 + index * 0.1, duration: 1.5 })).id);
	await callTool("link_clips", { elementIds: texts });
	const box = await boxOf(texts[0]);
	const middle = [box.x + box.width / 2, box.y + box.height / 2];
	await window.mouse.click(...middle);
	assert.deepEqual((await timeline()).selected.toSorted(), texts.toSorted());
	await press("Alt+ArrowRight");
	near((await clip(texts[1])).start, 1.1 + 1 / 30, 0.002, "the partner moved along");
	await press("Alt+Shift+ArrowLeft");
	near((await clip(texts[0])).start, 1 - 9 / 30, 0.002, "ten frames back");
	await undo();
	await undo();
	await window.keyboard.down("Alt");
	await window.mouse.click(...middle);
	await window.keyboard.up("Alt");
	assert.deepEqual((await timeline()).selected, [texts[0]]);
	await callTool("cut_range", { start: 1.5, end: 1.8, closeGap: false });
	const links = (await timeline()).tracks.flatMap(({ clips }) => clips).filter(({ text }) => text).map(({ start, link }) => ({ isLater: start > 1.6, link }));
	assert.equal(new Set(links.filter(({ isLater }) => isLater).map(({ link }) => link)).size, 1);
	assert.equal(new Set(links.map(({ link }) => link)).size, 2);
	await undo();
	await callTool("link_clips", { elementIds: texts, linked: false });
	assert.equal((await clip(texts[0])).link, undefined);
	await callTool("delete_clips", { elementIds: texts });
});

await step("gaps are closed, and everything after a moment is picked", async () => {
	const late = [];
	for (const start of [6, 9, 12]) late.push((await callTool("add_text", { text: `At ${start}`, start, duration: 1 })).id);
	assert.deepEqual((await callTool("select_after", { time: 8 })).elementIds.toSorted(), late.slice(1).toSorted());
	const track = (await timeline()).tracks.find(({ clips }) => clips.some(({ id }) => id === late[0]));
	assert.equal((await callTool("close_gaps", { trackId: track.id })).gapsClosed, 2);
	assert.deepEqual([await span(late[0]), await span(late[1]), await span(late[2])], [[6, 7], [7, 8], [8, 9]]);
	await callTool("delete_clips", { elementIds: late });
});

await step("labels colour clips on the timeline only", async () => {
	const before = await frame(1);
	await callTool("label_clips", { elementIds: [a], color: "green" });
	await callTool("label_clips", { elementIds: [b, c], color: "pink" });
	assert.equal((await clip(a)).label, "green");
	await shot("05-labels");
	assert.ok(difference(before, await frame(1)) < 0.05);
	await callTool("label_clips", { elementIds: [a, b, c] });
	assert.equal((await clip(a)).label, undefined);
});

await step("a group of clips drags smoothly among 240", async () => {
	const add = (index) => ({ tool: "add_text", args: { text: `T${index}`, start: 10 + index / 4, duration: 0.25 } });
	for (let from = 0; from < 240; from += 80) await callTool("edit_many", { steps: Array.from({ length: 80 }, (_, at) => add(from + at)) });
	const texts = (await timeline()).tracks.flatMap(({ clips }) => clips).filter(({ text }) => /^T\d+$/.test(text ?? ""));
	await callTool("link_clips", { elementIds: texts.slice(-20).map(({ id }) => id) });
	await callTool("press", { action: "timeline-zoom-fit" });
	await pause(1500);
	const box = await boxOf(texts.at(-10).id);
	const frames = window.evaluate(() => new Promise((resolve) => {
		const times = [];
		let last = performance.now();
		const tick = (now) => {
			times.push(now - last);
			last = now;
			if (times.length < 90) requestAnimationFrame(tick);
			else resolve(times.slice(5).toSorted((x, y) => x - y));
		};
		requestAnimationFrame(tick);
	}));
	const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
	await window.mouse.move(x, y);
	await window.mouse.down();
	for (let at = 0; at < 80; at++) await window.mouse.move(x + 40 + 30 * Math.sin(at / 9), y);
	const times = await frames;
	await window.mouse.up();
	const at = (share) => times[Math.floor(times.length * share)];
	assert.ok(at(0.5) < 34, `half of the frames took over ${at(0.5).toFixed(1)} ms`);
	return `half under ${at(0.5).toFixed(1)} ms, 95% under ${at(0.95).toFixed(1)} ms`;
});

await finish();
