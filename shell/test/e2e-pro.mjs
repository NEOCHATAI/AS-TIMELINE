// Steadying, tracking, 3D, formulas, timelines inside timelines, multicam and
// templates in the real app, through the tools agents use. The films are drawn
// here, so every test knows exactly what the picture should be.
//
//   node test/e2e-pro.mjs --packaged "<path to exe>"

import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { difference, ffmpeg, ffprobe, start } from "./harness.mjs";

const { callTool, step, frame, finish, shot, fixtures, window } = await start("pro");
const at = (name) => path.join(fixtures, name);
const near = (actual, expected, by, what) => assert.ok(Math.abs(actual - expected) <= by, `${what}: ${actual}, expected ${expected} (within ${by})`);
const timeline = () => callTool("get_timeline");
const allClips = async () => (await timeline()).tracks.flatMap((track) => track.clips);
const clear = async () => {
	const ids = (await allClips()).map(({ id }) => id);
	if (ids.length > 0) await callTool("delete_clips", { elementIds: ids });
};

const [W, H] = [640, 360];

/** Smooth noise that never repeats: something to hold on to everywhere. */
function texture(x, y) {
	const value = Math.sin(x * 0.071 + 3 * Math.sin(y * 0.043)) + Math.sin(y * 0.093 + 2 * Math.sin(x * 0.037)) + 0.6 * Math.sin((x + y) * 0.23) + 0.6 * Math.sin((x - 1.7 * y) * 0.19);
	return 118 + value * 24;
}

/** Writes a film from a function that gives each pixel's brightness, or [r, g, b]. */
function film(name, { frames, fps = 30, sound }, pixel) {
	const raw = Buffer.alloc(W * H * 3 * frames);
	let index = 0;
	for (let n = 0; n < frames; n++) {
		const draw = pixel(n);
		for (let y = 0; y < H; y++) {
			for (let x = 0; x < W; x++) {
				const value = draw(x, y);
				for (let c = 0; c < 3; c++) raw[index++] = Math.max(0, Math.min(255, Array.isArray(value) ? value[c] : value));
			}
		}
	}
	const source = at(`${name}.rgb`);
	writeFileSync(source, raw);
	ffmpeg(
		...["-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${W}x${H}`, "-r", fps, "-i", source],
		...(sound ? ["-ss", sound.from, "-t", frames / fps, "-i", sound.file, "-c:a", "aac"] : []),
		...["-pix_fmt", "yuv420p", "-c:v", "libx264", "-crf", 14, "-g", 30, "-shortest", at(`${name}.mp4`)],
	);
}

/** The middle of everything a test picture has of one colour, in canvas pixels from the centre. */
function middleOf({ data, info }, matches) {
	let [sumX, sumY, count] = [0, 0, 0];
	let [left, right] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
	for (let y = 0; y < info.height; y++) {
		for (let x = 0; x < info.width; x++) {
			const i = (y * info.width + x) * 3;
			if (!matches(data[i], data[i + 1], data[i + 2])) continue;
			sumX += x;
			sumY += y;
			count++;
			left = Math.min(left, x);
			right = Math.max(right, x);
		}
	}
	const scale = W / info.width;
	return count === 0 ? null : { x: (sumX / count + 0.5) * scale - W / 2, y: (sumY / count + 0.5) * scale - H / 2, count: count * scale * scale, width: (right - left + 1) * scale };
}
const isRed = (r, g, b) => r > 150 && g < 90 && b < 90;
const isGreen = (r, g, b) => g > 130 && r < 110 && b < 110;

// A camera that shakes: up to 14 pixels, differently in every frame.
const shake = (n) => ({ x: 9 * Math.sin(n * 1.9) + 5 * Math.sin(n * 0.83), y: 7 * Math.sin(n * 1.3 + 1) + 4 * Math.cos(n * 2.3) });
film("shaky", { frames: 60 }, (n) => {
	const { x: dx, y: dy } = shake(n);
	return (x, y) => texture(x + dx + 100, y + dy + 100);
});
// A checked square that wanders over a still background.
const wander = (n) => ({ x: 170 + n * 5, y: 180 + 60 * Math.sin(n / 9) });
film("target", { frames: 60 }, (n) => {
	const { x: cx, y: cy } = wander(n);
	return (x, y) => {
		const [u, v] = [x - cx, y - cy];
		if (Math.abs(u) > 28 || Math.abs(v) > 28) return texture(x, y) * 0.6;
		return (Math.floor((u + 28) / 14) + Math.floor((v + 28) / 14)) % 2 === 0 ? 235 : 40;
	};
});
// Two cameras at one concert; the second was started 0.7 seconds later.
ffmpeg("-f", "lavfi", "-i", "anoisesrc=d=6:c=pink:r=48000:a=0.5:seed=7,tremolo=f=3.1:d=0.9,vibrato=f=1.3:d=0.4", at("concert.wav"));
film("camera-1", { frames: 120, sound: { from: 0, file: at("concert.wav") } }, () => () => [200, 30, 30]);
film("camera-2", { frames: 90, sound: { from: 0.7, file: at("concert.wav") } }, () => () => [30, 180, 30]);

const media = {};
await step("a project with the test films", async () => {
	await callTool("create_project", { name: "Pro", width: W, height: H, fps: 30 });
	const { imported } = await callTool("import_media", { paths: ["shaky", "target", "camera-1", "camera-2"].map((name) => at(`${name}.mp4`)) });
	for (const { mediaId, name } of imported) media[name.replace(".mp4", "")] = mediaId;
	assert.equal(Object.keys(media).length, 4);
});

/** How much neighbouring pictures differ, over the whole film. */
async function unrest() {
	let last = null;
	let sum = 0;
	const times = Array.from({ length: 12 }, (_, i) => (20 + i) / 30);
	for (const time of times) {
		const picture = await frame(time);
		if (last) sum += difference(last, picture);
		last = picture;
	}
	return sum / (times.length - 1);
}

await step("steadying holds a shaking picture still", async () => {
	const { id } = await callTool("add_clip", { mediaId: media.shaky });
	const before = await unrest();
	await callTool("stabilize_clip", { elementId: id, mode: "lock" });
	const after = await unrest();
	assert.equal((await allClips())[0].stabilized, "lock");
	assert.ok(after < before * 0.35, `the pictures should differ much less: ${before.toFixed(2)} before, ${after.toFixed(2)} after`);
	for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) assert.ok((await frame(0.8)).at(x, y)[0] > 15, "no black edges");
	await callTool("stabilize_clip", { elementId: id, remove: true });
	near(await unrest(), before, 0.6, "off again");
	return `${before.toFixed(1)} to ${after.toFixed(1)}`;
});

const boxAt = (n) => ({ x: (wander(n).x - 32) / W, y: (wander(n).y - 32) / H, width: 64 / W, height: 64 / H });
let target;
await step("tracking follows a target both ways in time", async () => {
	await clear();
	target = await callTool("add_clip", { mediaId: media.target });
	const { path: found, timesLost } = await callTool("track_object", { elementId: target.id, time: 1, box: boxAt(30) });
	assert.equal(timesLost, 0);
	assert.ok(found[0].time < 0.1 && found.at(-1).time > 1.85, `followed from ${found[0].time} to ${found.at(-1).time}`);
	for (const { time, x, y } of found) {
		const real = wander(Math.round(time * 30));
		near(x, real.x - W / 2, 3, `x at ${time} s`);
		near(y, real.y - H / 2, 3, `y at ${time} s`);
	}
});

await step("a clip attached to the target stays on it", async () => {
	const rider = await callTool("add_shape", { shape: "ellipse", start: 0, duration: 2, params: { fill: "#ff0000" }, scale: 0.12 }).catch(async (error) => {
		const shapes = await callTool("list_styles", { kind: "shapes" });
		throw new Error(`${error.message}; shapes: ${JSON.stringify(shapes).slice(0, 400)}`);
	});
	await callTool("track_object", { elementId: target.id, time: 1, box: boxAt(30), use: "attach", riderId: rider.id, onTop: true });
	for (const n of [3, 20, 40, 56]) {
		const dot = middleOf(await frame(n / 30), isRed);
		assert.ok(dot, `the dot should be seen at picture ${n}`);
		near(dot.x, wander(n).x - W / 2, 5, `x at picture ${n}`);
		near(dot.y, wander(n).y - H / 2, 5, `y at picture ${n}`);
	}
	await callTool("delete_clips", { elementIds: [rider.id] });
});

await step("hiding the target covers it all the way, and only it", async () => {
	const plain = [];
	for (const n of [4, 30, 55]) plain.push(await frame(n / 30));
	const { effectId } = await callTool("track_object", { elementId: target.id, time: 1, box: boxAt(30), use: "black" });
	for (const [i, n] of [4, 30, 55].entries()) {
		const picture = await frame(n / 30, `hidden-${n}`);
		const { x, y } = wander(n);
		for (const [dx, dy] of [[0, 0], [-20, -20], [20, 20]]) assert.ok(Math.max(...picture.at((x + dx) / W, (y + dy) / H)) < 30, `covered at picture ${n}`);
		const far = [x > W / 2 ? 0.1 : 0.9, 0.5];
		near(picture.at(...far)[0], plain[i].at(...far)[0], 4, "the rest stays");
	}
	await callTool("remove_effect", { elementId: target.id, effectId });
});

let card;
await step("a 3D layer turns with perspective", async () => {
	await clear();
	card = await callTool("add_shape", { shape: "rectangle", start: 0, duration: 4, params: { fill: "#ff0000" }, scale: 0.5 });
	const flat = middleOf(await frame(1), isRed);
	const turned = await callTool("update_clip", { elementId: card.id, turn: 60 });
	assert.equal(turned.threeD, true);
	const picture = await frame(1, "turned");
	const shape = middleOf(picture, isRed);
	assert.ok(shape.width < flat.width * 0.7, `narrower: ${flat.width} to ${shape.width}`);
	// The right side went away, so it is the shorter one.
	const heightAt = (x) => Array.from({ length: 180 }, (_, y) => picture.at(0.5 + x / W, y / 179)).filter((colour) => isRed(...colour)).length;
	const edge = shape.width / 2 - 8;
	assert.ok(heightAt(-edge) > heightAt(edge) * 1.1, `left ${heightAt(-edge)}, right ${heightAt(edge)}`);
	await callTool("update_clip", { elementId: card.id, turn: 0, depth: 900 });
	const farther = middleOf(await frame(1), isRed);
	const distance = (Math.max(W, H) * 50) / 36;
	near(farther.width / flat.width, distance / (distance + 900), 0.03, "smaller when farther");
});

await step("the camera moves in on 3D layers and leaves flat ones alone", async () => {
	await callTool("update_clip", { elementId: card.id, depth: 0 });
	const still = middleOf(await frame(2), isRed);
	const camera = await callTool("add_camera", { start: 0, duration: 4, move: "push-in" });
	const [early, late] = [middleOf(await frame(0.05), isRed), middleOf(await frame(3.9), isRed)];
	near(early.width, still.width, 6, "starts where it was");
	near(late.width / still.width, 1 / 0.65, 0.05, "35 percent closer");
	await callTool("update_clip", { elementId: card.id, threeD: false });
	near(middleOf(await frame(3.9), isRed).width, still.width, 6, "a flat layer stays");
	await callTool("update_clip", { elementId: card.id, threeD: true });
	await callTool("animate_effect", { elementId: camera.id, param: "x", keyframes: [{ time: 0, value: 0 }, { time: 4, value: 100 }] });
	assert.ok(middleOf(await frame(3.9), isRed).x < -100, "the camera went right, so the card goes left");
	await callTool("delete_clips", { elementIds: [camera.id] });
});

await step("a formula drives a setting, and can be taken off", async () => {
	await callTool("update_clip", { elementId: card.id, threeD: false, scale: 0.1 });
	const { formulas } = await callTool("set_formula", { elementId: card.id, property: "x", formula: "value + time * 50" });
	assert.equal(Object.values(formulas)[0], "value + time * 50");
	for (const time of [0.5, 2, 3]) near(middleOf(await frame(time), isRed).x, time * 50, 3, `at ${time} s`);
	await assert.rejects(callTool("set_formula", { elementId: card.id, property: "x", formula: "value +* 2" }));
	await callTool("set_formula", { elementId: card.id, property: "x", formula: "" });
	near(middleOf(await frame(2), isRed).x, 0, 3, "back in the middle");
});

await step("resizing on the canvas saves the size, not what a formula makes of the rest", async () => {
	const before = await callTool("update_clip", { elementId: card.id, scale: 0.3, rotation: 0 });
	await callTool("set_formula", { elementId: card.id, property: "rotation", formula: "value + 30" });
	await callTool("set_playhead", { time: 1 });
	await window.locator(`[data-element-id="${card.id}"] button`).first().click();
	const canvas = await window.getByLabel("Preview canvas").boundingBox();
	const corner = await window.locator('button[style*="-resize"]').first().boundingBox();
	const [cx, cy] = [canvas.x + canvas.width / 2, canvas.y + canvas.height / 2];
	const [x, y] = [corner.x + corner.width / 2, corner.y + corner.height / 2];
	await window.mouse.move(x, y);
	await window.mouse.down();
	await window.mouse.move(cx + (x - cx) * 1.5, cy + (y - cy) * 1.5, { steps: 8 });
	await window.mouse.up();
	const after = (await allClips()).find(({ id }) => id === card.id);
	assert.ok(after.scaleX > before.scaleX * 1.3 && after.scaleX < before.scaleX * 1.7, `${before.scaleX} became ${after.scaleX}`);
	assert.equal(after.rotation, 0, "the formula adds its 30 degrees to this");
	await callTool("undo");
	await callTool("set_formula", { elementId: card.id, property: "rotation", formula: "" });
	await callTool("update_clip", { elementId: card.id, scale: 0.1 });
});

let compound;
await step("several clips become one, with the same picture", async () => {
	await clear();
	await callTool("add_clip", { mediaId: media.target });
	const dot = await callTool("add_shape", { shape: "ellipse", start: 0.5, duration: 1, params: { fill: "#ff0000" }, scale: 0.3 });
	const before = [];
	for (const time of [0.2, 0.8, 1.7]) before.push(await frame(time));
	const inside = (await allClips()).map(({ id }) => id);
	compound = await callTool("make_compound", { elementIds: inside, name: "Opening" });
	const { tracks, timelines } = await timeline();
	assert.equal(tracks.flatMap(({ clips }) => clips).length, 1);
	assert.deepEqual(timelines.map(({ name, isOpen }) => [name, isOpen]).at(-1), ["Opening", false]);
	for (const [i, time] of [0.2, 0.8, 1.7].entries()) assert.ok(difference(before[i], await frame(time, `compound-${i}`)) < 1.5, `the picture at ${time} s changed by ${difference(before[i], await frame(time)).toFixed(2)}`);
	// Smaller, all of it shrinks together, and what is around it is empty.
	await callTool("update_clip", { elementId: compound.id, scale: 0.5 });
	const small = await frame(0.8, "compound-small");
	assert.deepEqual(small.at(0.05, 0.05), [0, 0, 0]);
	assert.ok(middleOf(small, isRed).count < middleOf(before[1], isRed).count * 0.3);
	await callTool("update_clip", { elementId: compound.id, scale: 1 });
	return `${dot.id ? "ok" : ""}`;
});

await step("an edit inside shows outside, and undo finds its way back", async () => {
	const inner = await callTool("open_timeline", { elementId: compound.id });
	const dot = inner.tracks.flatMap(({ clips }) => clips).find(({ type }) => type === "graphic");
	assert.ok(dot, "the dot is in the inner timeline");
	await callTool("update_clip", { elementId: dot.id, x: 200 });
	await callTool("open_timeline", { back: true });
	near(middleOf(await frame(0.8), isRed).x, 200, 6, "the dot moved outside too");
	await callTool("undo");
	assert.equal((await timeline()).timelines.find(({ isOpen }) => isOpen).name, "Opening", "undo shows what it changed");
	await callTool("open_timeline", { back: true });
	near(middleOf(await frame(0.8), isRed).x, 0, 6, "and back");
	const { clips } = await callTool("break_compound", { elementId: compound.id });
	assert.equal(clips.length, 2);
	assert.equal((await timeline()).timelines.length, 1, "its timeline is gone");
});

await step("see-through parts of a compound clip stay see-through", async () => {
	await clear();
	await callTool("add_clip", { mediaId: media.target });
	const dot = await callTool("add_shape", { shape: "ellipse", start: 0, duration: 2, params: { fill: "#ff0000" }, scale: 0.3 });
	await callTool("update_clip", { elementId: dot.id, opacity: 0.5 });
	const before = await frame(1);
	await callTool("make_compound", { elementIds: [dot.id] });
	const after = await frame(1, "see-through");
	assert.ok(difference(before, after) < 1.5, `changed by ${difference(before, after).toFixed(2)}`);
});

await step("two cameras line up by their sound, and can be cut between", async () => {
	await clear();
	const one = await callTool("add_clip", { mediaId: media["camera-1"], start: 0 });
	const two = await callTool("add_clip", { mediaId: media["camera-2"], start: 0 });
	assert.notEqual(one.trackId, two.trackId);
	const { clip, unmatched } = await callTool("make_multicam", { elementIds: [one.id, two.id] });
	assert.deepEqual(unmatched, []);
	assert.equal(clip.cameras.length, 2);
	assert.ok(middleOf(await frame(2), isRed), "camera 1 at first");
	const right = await callTool("switch_camera", { elementId: clip.id, camera: 2, time: 2 });
	assert.ok(middleOf(await frame(1.9), isRed) && middleOf(await frame(2.1), isGreen), "a cut to camera 2");
	near(right.start, 2, 0.02, "the cut");
	// The second film starts 0.7 seconds in: that is where its sound fits.
	const inner = await callTool("open_timeline", { elementId: clip.id });
	const starts = Object.fromEntries(inner.tracks.flatMap(({ clips }) => clips).map(({ name, start: begins }) => [name, begins]));
	near(starts["camera-2.mp4"] - starts["camera-1.mp4"], 0.7, 0.03, "lined up");
	await callTool("open_timeline", { back: true });
	await shot("multicam");
	return `${(starts["camera-2.mp4"] - starts["camera-1.mp4"]).toFixed(3)} s`;
});

await step("a compound and a multicam clip export", async () => {
	const file = at("out.mp4");
	await callTool("export_video", { path: file, quality: "medium" });
	const pictures = path.join(fixtures, "out-%d.png");
	ffmpeg("-i", file, "-vf", "fps=1", pictures);
	const sound = ffprobe("-select_streams", "a", "-show_entries", "stream=codec_type", "-of", "csv=p=0", file);
	assert.match(sound, /audio/, "the clips inside are heard");
});

await step("every template makes an edit of the same media", async () => {
	const templates = await callTool("list_styles", { kind: "templates" });
	assert.ok(templates.length >= 8, `${templates.length} templates`);
	for (const { id } of templates) {
		await clear();
		const { clips, seconds } = await callTool("apply_template", { template: id, mediaIds: [media.shaky, media.target, media["camera-1"]] });
		assert.ok(clips.length >= 3 && seconds > 1, `${id}: ${clips.length} clips, ${seconds} s`);
		const middle = await frame(seconds / 2, `template-${id}`);
		assert.ok(middle.data.some((value) => value > 60), `${id} shows something`);
	}
	return `${templates.length}`;
});

await step("everything is still there after closing and opening", async () => {
	await clear();
	const one = await callTool("add_clip", { mediaId: media["camera-1"], start: 0 });
	const two = await callTool("add_clip", { mediaId: media["camera-2"], start: 0 });
	const { clip } = await callTool("make_multicam", { elementIds: [one.id, two.id], name: "Concert" });
	await callTool("switch_camera", { elementId: clip.id, camera: 2, time: 2 });
	const { project } = await timeline();
	await callTool("close_project");
	const again = await callTool("open_project", { projectId: project.id });
	const clips = again.tracks.flatMap((track) => track.clips);
	assert.deepEqual(clips.map(({ camera }) => camera), [1, 2]);
	assert.ok(middleOf(await frame(2.2), isGreen), "camera 2 after the cut");
	await window.waitForTimeout(500);
	await shot("reopened");
});

await step("deleted media comes back with undo, and is really gone after closing", async () => {
	const names = async () => (await timeline()).media.map(({ name }) => name);
	const remove = async () => {
		await window.getByRole("tablist", { name: "Library" }).getByRole("tab", { name: "Media", exact: true }).click();
		await window.getByTestId("library").getByText("camera-1.mp4").and(window.locator(":not(.sr-only)")).first().click({ button: "right" });
		await window.getByRole("menuitem", { name: "Delete", exact: true }).click();
		await window.waitForTimeout(600);
		assert.ok(!(await names()).includes("camera-1.mp4"));
	};
	const { project } = await timeline();
	const reopen = async () => {
		await callTool("close_project");
		await callTool("open_project", { projectId: project.id });
	};
	await clear();
	await callTool("add_clip", { mediaId: media["camera-1"], start: 0 });
	await reopen();
	await remove();
	assert.equal((await allClips()).length, 0);
	await callTool("undo");
	assert.ok(middleOf(await frame(1), isRed), "its picture is back");
	await reopen();
	assert.ok(middleOf(await frame(1), isRed), "and stays");
	await remove();
	await reopen();
	assert.ok(!(await names()).includes("camera-1.mp4"));
});

await finish();
