// Drives the agent tools for titles, looks, motion, sound, scenes, packs and
// other editors in the real app, and checks the picture or the numbers.
//
//   AS_TIMELINE_DEV_URL=http://127.0.0.1:3111 node test/e2e-studio.mjs
//   node test/e2e-studio.mjs --packaged "<path to exe>"

import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { difference, ffmpeg, start } from "./harness.mjs";

const { window, callTool, step, frame, finish, shot, fixtures, out } = await start("studio");
const at = (name) => path.join(fixtures, name);
const allClips = async () => (await callTool("get_timeline")).tracks.flatMap((track) => track.clips);
const near = (actual, expected, by, what) => assert.ok(Math.abs(actual - expected) <= by, `${what}: ${actual}, expected ${expected}`);

// Three hard cuts with a click every half second (120 bpm), quiet between 2 s and 3.5 s.
ffmpeg(
	...["-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=2"],
	...["-f", "lavfi", "-i", "smptebars=s=640x360:r=30:d=2"],
	...["-f", "lavfi", "-i", "mandelbrot=s=640x360:r=30,trim=duration=2"],
	...["-f", "lavfi", "-i", "aevalsrc='0.3*sin(2*PI*330*t)*(lt(t,2)+gt(t,3.5))':s=48000:d=6"],
	...["-filter_complex", "[0:v]setsar=1[a];[1:v]setsar=1[b];[2:v]setsar=1,format=yuv420p[c];[a][b][c]concat=n=3:v=1:a=0[v]"],
	...["-map", "[v]", "-map", "3:a", "-t", 6, "-pix_fmt", "yuv420p", "-c:v", "libx264", "-c:a", "aac", at("shots.mp4")],
);
ffmpeg("-f", "lavfi", "-i", "aevalsrc='0.8*sin(2*PI*90*t)*exp(-30*mod(t,0.5))':s=48000:d=12", at("beat.wav"));
writeFileSync(
	at("Cold Night.cube"),
	`TITLE "Cold Night"\nLUT_3D_SIZE 2\n${[0, 1].flatMap((b) => [0, 1].flatMap((g) => [0, 1].map((r) => `${r * 0.3} ${g * 0.5} ${0.3 + b * 0.7}`))).join("\n")}\n`,
);
writeFileSync(at("lines.vtt"), "WEBVTT\n\n00:00.500 --> 00:01.500\nHello there\n\n00:02.000 --> 00:03.000\nGeneral greeting\n");
writeFileSync(
	at("spin.json"),
	JSON.stringify({
		v: "5.7.0", fr: 30, ip: 0, op: 60, w: 200, h: 200, nm: "Spin", ddd: 0, assets: [],
		layers: [{
			ddd: 0, ind: 1, ty: 4, nm: "Box", sr: 1, ao: 0, ip: 0, op: 60, st: 0, bm: 0,
			ks: { o: { a: 0, k: 100 }, r: { a: 0, k: 0 }, a: { a: 0, k: [0, 0, 0] }, s: { a: 0, k: [100, 100, 100] }, p: { a: 1, k: [{ t: 0, s: [40, 100, 0], i: { x: 1, y: 1 }, o: { x: 0, y: 0 } }, { t: 59, s: [160, 100, 0] }] } },
			shapes: [{ ty: "gr", it: [{ ty: "rc", d: 1, s: { a: 0, k: [70, 70] }, p: { a: 0, k: [0, 0] }, r: { a: 0, k: 0 } }, { ty: "fl", c: { a: 0, k: [1, 0, 0.4, 1] }, o: { a: 0, k: 100 }, r: 1 }, { ty: "tr", p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } }] }],
		}],
	}),
);

let clip;
await step("a project with one video", async () => {
	await callTool("create_project", { name: "Studio", width: 640, height: 360, fps: 30 });
	const { imported } = await callTool("import_media", { paths: [at("shots.mp4")] });
	clip = await callTool("add_clip", { mediaId: imported[0].mediaId });
	near(clip.duration, 6, 0.1, "length");
});

await step("effects and transitions can be searched", async () => {
	const status = await callTool("get_status");
	const names = Object.values(status.effects).flat();
	assert.ok(names.length >= 140, `${names.length} effects`);
	assert.ok(Object.values(status.transitions).flat().length >= 180);
	const { items, total } = await callTool("find_effects", { query: "glitch" });
	assert.ok(total > 3 && items[0].params, "found too little");
	const { items: wipes } = await callTool("find_effects", { kind: "transition", category: "Wipe", limit: 5 });
	assert.equal(wipes.length, 5);
	return `${names.length} effects`;
});

await step("a video is split where its shots change", async () => {
	const { cuts } = await callTool("split_at_scenes", { elementId: clip.id });
	assert.equal(cuts, 2);
	const starts = (await allClips()).map(({ start }) => start).sort((a, b) => a - b);
	near(starts[1], 2, 0.05, "second shot");
	near(starts[2], 4, 0.05, "third shot");
	await callTool("undo");
	assert.equal((await allClips()).length, 1, "one undo should bring the clip back");
});

await step("a library transition with settings", async () => {
	const { cuts } = await callTool("split_at_scenes", { elementId: clip.id });
	assert.equal(cuts, 2);
	const second = (await allClips()).sort((a, b) => a.start - b.start)[1];
	const plain = await frame(2.2);
	const { items } = await callTool("find_effects", { kind: "transition", category: "Zoom", limit: 300 });
	const choice = items.find(({ params }) => params.some(({ type }) => type === "number"));
	const setting = choice.params.find(({ type }) => type === "number");
	const set = await callTool("set_transition", { elementId: second.id, type: choice.type, duration: 1, params: { [setting.key]: setting.max ?? setting.default } });
	assert.equal(set.transitionIn.type, choice.type);
	assert.ok(difference(plain, await frame(2.2, "transition")) > 1, "nothing to see");
	await assert.rejects(callTool("set_transition", { elementId: second.id, type: choice.type, params: { nonsense: 1 } }), /no parameter/);
	return choice.name;
});

await step("a title with my own words", async () => {
	const titles = await callTool("list_styles", { kind: "titles" });
	assert.ok(titles.length >= 20, `${titles.length} titles`);
	const design = titles.find(({ id }) => id === "lower-accent");
	const before = await frame(1.5);
	const { clips } = await callTool("add_title", { template: design.id, start: 0, texts: { Name: "Ana Ruiz", Role: "Pilot" } });
	assert.ok(clips.some(({ text }) => text === "Ana Ruiz"));
	assert.ok(difference(before, await frame(1.5, "title")) > 0.5, "the title isn't visible");
	await assert.rejects(callTool("add_title", { template: design.id, start: 0, texts: { Nope: "x" } }), /no text called/);
	await callTool("undo");
	return `${titles.length} titles`;
});

await step("text looks and animations", async () => {
	const text = await callTool("add_text", { text: "BIG WORDS", start: 0, duration: 3, fontSize: 30 });
	const plain = await frame(1.5);
	await callTool("style_text", { elementIds: [text.id], look: "neon-pink" });
	assert.ok(difference(plain, await frame(1.5, "look")) > 0.3, "the look changed nothing");
	const settled = await frame(0.1);
	await callTool("set_motion", { elementIds: [text.id], phase: "in", preset: "pop", duration: 1 });
	assert.ok(difference(settled, await frame(0.1, "text-in")) > 0.3, "no animation at the start");
	await assert.rejects(callTool("set_motion", { elementIds: [text.id], phase: "in", preset: "nope" }), /no text animation/);
	await callTool("delete_clips", { elementIds: [text.id] });
});

await step("clips move with presets and with keyframes", async () => {
	const [first] = (await allClips()).filter(({ type }) => type === "video").sort((a, b) => a.start - b.start);
	const still = await frame(1.9);
	await callTool("set_motion", { elementIds: [first.id], phase: "loop", preset: "ken-burns-in", intensity: 300 });
	assert.ok(difference(still, await frame(1.9, "ken-burns")) > 1, "the preset didn't move it");
	await callTool("set_motion", { elementIds: [first.id], phase: "loop", preset: "none" });
	assert.ok(difference(still, await frame(1.9)) < 0.5, "removing it didn't put it back");
	await callTool("animate_property", { elementId: first.id, property: "opacity", keyframes: [{ time: 0, value: 0 }, { time: 1, value: 1 }] });
	const dark = await frame(0);
	assert.ok(dark.data.every((value) => value < 12), "it should start black");
	await assert.rejects(callTool("animate_property", { elementId: first.id, property: "x", keyframes: [{ time: 60, value: 0 }] }), /outside the clip/);
	await callTool("undo");
});

await step("shapes", async () => {
	const before = await frame(1);
	const shape = await callTool("add_shape", { shape: "star", start: 0, duration: 2, scale: 0.5 });
	assert.equal(shape.type, "graphic");
	assert.ok(difference(before, await frame(1, "shape")) > 1);
	await callTool("undo");
});

await step("a LUT, subtitles and a Lottie animation come in through one import", async () => {
	const before = await frame(1);
	const result = await callTool("import_media", { paths: [at("Cold Night.cube"), at("lines.vtt"), at("spin.json")] });
	assert.equal(result.failed, undefined, JSON.stringify(result.failed));
	assert.equal(result.captions, 2);
	assert.equal(result.animations.length, 1);
	const [lut] = result.effects;
	assert.equal(lut.name, "Cold Night");
	const animation = (await allClips()).find(({ type }) => type === "graphic");
	assert.ok(animation, "no animation clip");
	const early = await frame(animation.start + 0.05, "lottie-start");
	const late = await frame(animation.start + 1.9, "lottie-end");
	assert.ok(difference(early, late) > 1, "the animation doesn't move");
	const [first] = (await allClips()).filter(({ type }) => type === "video");
	await callTool("add_effect", { elementId: first.id, effect: lut.type });
	const graded = await frame(1, "lut");
	assert.ok(difference(before, graded) > 5, "the LUT changed nothing");
	await callTool("delete_clips", { elementIds: [animation.id] });
});

await step("captions change style", async () => {
	const before = await frame(1);
	const { captions } = await callTool("style_captions", { style: "karaoke-box", place: "middle" });
	assert.equal(captions, 2);
	assert.ok(difference(before, await frame(1, "captions")) > 0.3);
});

await step("the mixer, voices and loudness", async () => {
	const { imported } = await callTool("import_media", { paths: [at("beat.wav")] });
	const music = await callTool("add_clip", { mediaId: imported[0].mediaId, start: 0 });
	const mixer = await callTool("set_mixer", { trackId: music.trackId, volumeDb: -6, pan: -40 });
	const track = mixer.tracks.find(({ id }) => id === music.trackId);
	assert.equal(track.volumeDb, -6);
	assert.equal(track.pan, -40);
	await assert.rejects(callTool("set_mixer", { volumeDb: -3 }), /trackId/);
	await callTool("set_voice", { elementIds: [music.id], preset: "radio" });
	await callTool("set_voice", { elementIds: [music.id], preset: "original" });
	const { after } = await callTool("normalize_audio", { targetLufs: -16 });
	near(after, -16, 1, "loudness");
	const { bpm, markers } = await callTool("mark_beats", { elementIds: [music.id] });
	near(bpm, 120, 2, "tempo");
	assert.ok(markers > 15, `${markers} markers`);
	assert.equal((await callTool("mark_beats", { remove: true })).markers, 0);
	await callTool("delete_clips", { elementIds: [music.id] });
	return `${bpm} bpm, ${after.toFixed(1)} LUFS`;
});

await step("pauses are cut out", async () => {
	const videos = (await allClips()).filter(({ type }) => type === "video");
	const { removedSeconds } = await callTool("remove_silences", { elementIds: videos.map(({ id }) => id) });
	near(removedSeconds, 1.3, 0.25, "removed");
	await callTool("undo");
	return `${removedSeconds.toFixed(2)}s`;
});

await step("the edit goes to another editor and comes back", async () => {
	for (const type of ["otio", "xml", "fcpxml", "edl", "srt"]) {
		const { bytes } = await callTool("export_timeline", { path: path.join(out, `cut.${type}`), mediaFolder: fixtures });
		assert.ok(bytes > 50, `${type} is empty`);
	}
	assert.match(readFileSync(path.join(out, "cut.srt"), "utf8"), /Hello there/);
	await assert.rejects(callTool("export_timeline", { path: path.join(out, "cut.edl") }), /already exists/);
	const { timelines } = await callTool("import_media", { paths: [path.join(out, "cut.xml")] });
	assert.deepEqual(timelines[0].missingMedia, []);
	assert.equal((await allClips()).filter(({ type }) => type === "video").length, 3);
});

await step("the app's own commands", async () => {
	const count = (await allClips()).length;
	const [first] = (await allClips()).filter(({ type }) => type === "video").sort((a, b) => a.start - b.start);
	await callTool("set_playhead", { time: first.start + 1 });
	const after = await callTool("press", { action: "split", elementIds: [first.id] });
	assert.equal(after.tracks.flatMap((track) => track.clips).length, count + 1);
	await callTool("undo");
});

await step("galleries: search, categories and settings tabs", async () => {
	const panel = (name) => window.getByRole("tablist", { name: "Library" }).getByRole("tab", { name, exact: true }).click();
	await panel("Effects");
	await window.getByLabel("Search effects").fill("vhs");
	await window.waitForSelector("[data-testid^=effect-]");
	const found = await window.locator("[data-testid^=effect-]").count();
	assert.ok(found > 0 && found < 40, `${found} found`);
	await shot("effects-search");
	await window.getByLabel("Search effects").fill("");
	await window.waitForTimeout(400);
	await shot("effects");
	await panel("Transitions");
	await window.waitForSelector("[data-testid^=transition-]");
	await window.waitForTimeout(600);
	await shot("transitions");
	return `${found} for "vhs"`;
});

await finish();
