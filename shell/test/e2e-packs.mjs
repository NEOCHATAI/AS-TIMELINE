// Checks effects and transitions from other tools in the real app: the library
// that ships with it, files imported from packs, and projects that use
// something that was removed.
//
//   AS_TIMELINE_DEV_URL=http://127.0.0.1:3111 node test/e2e-packs.mjs
//   node test/e2e-packs.mjs [--packaged "<path to exe>"]

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { difference, ffmpeg, sharp, shellRoot, start } from "./harness.mjs";
import { makeZip } from "./make-zip.mjs";

const { window, callTool, step, frame, finish, out, fixtures } = await start("packs");
const samples = path.resolve(shellRoot, "../apps/web/src/packs/__tests__/fixtures");
const sample = (name) => readFileSync(path.join(samples, name));

/** What the import button does, with files from this script. */
const importPack = (files) =>
	window.evaluate(async (list) => {
		const files = list.map(({ name, base64 }) => new File([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], name));
		const { installed, failed, other } = await window.__asTimelinePacks.importPackFiles(files);
		return { installed, failed, other: other.map((file) => file.name) };
	}, Object.entries(files).map(([name, data]) => ({ name, base64: Buffer.from(data).toString("base64") })));
const catalogue = (kind) => window.evaluate((name) => window.__asTimelinePacks[name](), kind === "effect" ? "listEffects" : "listTransitions");
const near = (got, wanted, slack = 12) => assert.ok(got.every((value, i) => Math.abs(value - wanted[i]) <= slack), `got ${got}, wanted about ${wanted}`);
const [RED, BLUE, WHITE] = [[200, 40, 40], [40, 60, 200], [255, 255, 255]];

const film = (name, color) => {
	const file = path.join(fixtures, name);
	// Lossless RGB keeps the colours exact, so the sums below hold.
	ffmpeg("-f", "lavfi", "-i", `color=c=${color}:size=640x360:rate=30:duration=3`, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", 8, "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-vf", "scale=out_color_matrix=bt709", file);
	return file;
};
const badge = path.join(fixtures, "badge.png");
await sharp({ create: { width: 640, height: 360, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
	.composite([{ input: { create: { width: 80, height: 60, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } }, left: 20, top: 20 }])
	.png()
	.toFile(badge);

try {
	const { project } = await callTool("create_project", { name: "Packs", width: 640, height: 360, fps: 30 });
	const projectId = project.id;
	const { imported } = await callTool("import_media", { paths: [film("red.mp4", "0xC82828"), film("blue.mp4", "0x283CC8"), badge] });
	const a = await callTool("add_clip", { mediaId: imported[0].mediaId, start: 0, duration: 3 });
	const b = await callTool("add_clip", { mediaId: imported[1].mediaId, start: 3, duration: 3 });
	const clips = async () => (await callTool("get_timeline")).tracks.flatMap((track) => track.clips);
	const clearEffects = async () => {
		for (const clip of await clips()) for (const effect of clip.effects ?? []) await callTool("remove_effect", { elementId: clip.id, effectId: effect.id });
	};
	const MIDDLE = [0.5, 0.5];

	await step("the library is listed with credits, and clips play as they are", async () => {
		await window.waitForFunction(() => window.__asTimelinePacks?.listTransitions().length > 100, null, { timeout: 30_000 });
		const [effects, transitions] = [await catalogue("effect"), await catalogue("transition")];
		const shipped = [...effects, ...transitions].filter((entry) => entry.origin === "library");
		for (const entry of shipped) {
			assert.ok(entry.name && entry.category && entry.author && entry.licence && entry.isBuiltin && entry.keywords.length > 0, `${entry.type} is missing something`);
		}
		assert.equal(new Set(shipped.map((entry) => entry.type)).size, shipped.length, "two items share a type");
		near((await frame(1)).at(...MIDDLE), RED);
		near((await frame(4)).at(...MIDDLE), BLUE);
		return `${shipped.filter((entry) => entry.kind === "effect").length} effects, ${shipped.filter((entry) => entry.kind === "transition").length} transitions`;
	});

	await step("a library effect changes the clip it is on, and only that one", async () => {
		await callTool("add_effect", { elementId: a.id, effect: "isf-rgb-invert" });
		near((await frame(1, "inverted")).at(...MIDDLE), RED.map((value) => 255 - value));
		near((await frame(4)).at(...MIDDLE), BLUE);
	});

	let overlay;
	await step("a library transition mixes two clips under an untouched overlay", async () => {
		await clearEffects();
		await callTool("set_transition", { elementId: b.id, type: "gl-directional", duration: 1 });
		near((await frame(2.9)).at(...MIDDLE), RED);
		const half = await frame(3.5, "push");
		near(half.at(0.5, 0.15), BLUE);
		near(half.at(0.5, 0.85), RED);
		near((await frame(4.2)).at(...MIDDLE), BLUE);
		overlay = await callTool("add_clip", { mediaId: imported[2].mediaId, start: 0, duration: 6 });
		assert.notEqual(overlay.trackId, b.trackId, "the badge went on the same track");
		const withBadge = await frame(3.5, "push-badge");
		near(withBadge.at(0.09, 0.13), WHITE);
		near(withBadge.at(0.5, 0.15), BLUE);
		near(withBadge.at(0.5, 0.85), RED);
	});

	await step("the exported file matches the preview", async () => {
		await callTool("add_effect", { elementId: a.id, effect: "isf-corner-color-tint" });
		const target = path.join(out, "packs.mp4");
		await callTool("export_video", { path: target, includeAudio: false, quality: "very_high" });
		const worst = [];
		for (const time of [1, 3.3, 3.5, 3.7, 5]) {
			const file = path.join(out, `export-${time}.png`);
			ffmpeg("-ss", time, "-i", target, "-frames:v", 1, "-vf", "scale=320:180", file);
			const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
			worst.push(difference({ data, info }, await frame(time, `preview-${time}`)));
		}
		assert.ok(Math.max(...worst) < 6, `mean differences ${worst.map((value) => value.toFixed(1))}`);
		return `mean differences ${worst.map((value) => value.toFixed(1)).join(", ")}`;
	});

	let types = {};
	await step("an ISF effect, a DCTL, a GL transition and a zip are imported", async () => {
		await clearEffects();
		const loose = await importPack({ "all-inputs.fs": sample("all-inputs.fs"), "print-look.dctl": sample("print-look.dctl"), "soft-circle.glsl": sample("soft-circle.glsl"), "remembers.fs": sample("remembers.fs"), "song.mp3": "x" });
		assert.deepEqual(loose.installed.map((entry) => entry.name).sort(), ["All Inputs", "Print Look", "Soft Circle"]);
		assert.deepEqual(loose.failed.map((entry) => entry.name), ["remembers.fs"]);
		assert.deepEqual(loose.other, ["song.mp3"]);
		const zipped = await importPack({ "my-pack.zip": makeZip({ "My Pack/LICENSE": "MIT License", "My Pack/swap.3dl": sample("swap.3dl"), "My Pack/box-shift.dctl": sample("box-shift.dctl"), "My Pack/title.srt": "1" }) });
		assert.deepEqual(zipped.failed, []);
		assert.deepEqual(zipped.other, ["title.srt"]);
		types = Object.fromEntries([...loose.installed, ...zipped.installed].map((entry) => [entry.name, entry.type]));

		await callTool("add_effect", { elementId: a.id, effect: types["All Inputs"], params: { invert: true } });
		near((await frame(1, "isf")).at(...MIDDLE), RED.map((value) => 255 - value));
		await clearEffects();
		await callTool("add_effect", { elementId: a.id, effect: types["Print Look"], params: { swapRB: true } });
		near((await frame(1, "dctl")).at(...MIDDLE), [...RED].reverse());
		await clearEffects();
		await callTool("add_effect", { elementId: a.id, effect: types.Swap });
		near((await frame(1, "lut")).at(...MIDDLE), [...RED].reverse());
		await clearEffects();
		await callTool("set_transition", { elementId: b.id, type: types["Soft Circle"], duration: 1 });
		const circle = await frame(3.5, "circle");
		near(circle.at(...MIDDLE), BLUE);
		near(circle.at(0.98, 0.95), RED);
	});

	await step("imports are still there after the window reloads, and the project uses them", async () => {
		await callTool("add_effect", { elementId: a.id, effect: types["Print Look"], params: { swapRB: true } });
		await callTool("close_project", {});
		await window.reload();
		await window.waitForSelector("text=All projects", { timeout: 90_000 });
		await callTool("open_project", { projectId });
		near((await frame(1, "reopened")).at(...MIDDLE), [...RED].reverse());
		const circle = await frame(3.5);
		near(circle.at(...MIDDLE), BLUE);
		// The outgoing clip keeps its effect while the transition runs.
		near(circle.at(0.98, 0.95), [...RED].reverse());
	});

	await step("a project whose effect and transition were removed still opens and plays", async () => {
		await callTool("close_project", {});
		for (const name of ["Print Look", "Soft Circle"]) assert.equal(await window.evaluate((type) => window.__asTimelinePacks.uninstallItem(type), types[name]), true);
		await callTool("open_project", { projectId });
		near((await frame(1, "missing")).at(...MIDDLE), RED);
		near((await frame(2.9)).at(...MIDDLE), RED);
		near((await frame(3.5)).at(...MIDDLE), BLUE);
		const first = (await clips()).find((clip) => clip.id === a.id);
		assert.deepEqual((first.effects ?? []).map((effect) => effect.type), [types["Print Look"]], "the effect was dropped from the project");
		const missing = await window.evaluate(() => window.__asTimelinePacks.findMissingItems());
		assert.deepEqual(missing.map((entry) => [entry.kind, entry.type]).sort(), [["effect", types["Print Look"]], ["transition", types["Soft Circle"]]]);
		await callTool("export_video", { path: path.join(out, "missing.mp4"), includeAudio: false });
	});

	await step("installing them again brings them back", async () => {
		const again = await importPack({ "print-look.dctl": sample("print-look.dctl"), "soft-circle.glsl": sample("soft-circle.glsl") });
		assert.deepEqual(again.installed.map((entry) => entry.type).sort(), [types["Print Look"], types["Soft Circle"]].sort());
		near((await frame(1)).at(...MIDDLE), [...RED].reverse());
		near((await frame(3.5)).at(0.98, 0.95), [...RED].reverse());
	});
} finally {
	await finish();
}
