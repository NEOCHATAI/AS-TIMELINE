// How smooth the editor is with a real-world amount of work on the timeline.
//   node test/perf.mjs [--packaged "<exe>"]
// Drives the window like a person would and measures the time between frames.

import { writeFileSync } from "node:fs";
import path from "node:path";
import { ffmpeg, start } from "./harness.mjs";

const t = await start("perf");
const { window: w, callTool } = t;
const clip = path.join(t.fixtures, "clip.mp4");
ffmpeg("-f", "lavfi", "-i", "testsrc2=size=1920x1080:rate=30", "-f", "lavfi", "-i", "sine=frequency=330", "-t", 20, "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", clip);

await t.step("build a timeline with many clips", async () => {
	await callTool("create_project", { name: "Heavy", width: 1920, height: 1080, fps: 30 });
	const { imported } = await callTool("import_media", { paths: [clip] });
	const mediaId = imported[0].mediaId;
	for (let copy = 0; copy < 8; copy++) await callTool("add_clip", { mediaId });
	// One cut every second on every track.
	const { tracks } = await callTool("get_timeline");
	const clips = tracks.find((track) => track.role === "main").clips;
	// From the end backwards, so the clip being cut keeps its id.
	for (const item of clips) {
		for (let at = Math.floor(item.start) + 19; at > item.start; at--) await callTool("split_clip", { elementId: item.id, time: at });
	}
	const cues = Array.from({ length: 80 }, (_, index) => ({ start: index * 2, end: index * 2 + 1.8, text: `Caption number ${index}` }));
	await callTool("add_captions", { cues });
	const after = await callTool("get_timeline");
	return `${after.tracks.reduce((sum, track) => sum + track.clips.length, 0)} clips`;
});

/** Frame times while `act` runs. */
async function measure(name, act) {
	await w.evaluate(() => {
		const log = [];
		let last = performance.now();
		let isOn = true;
		const tick = (now) => {
			log.push(now - last);
			last = now;
			if (isOn) requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
		window.__stopPerf = () => {
			isOn = false;
			return log.slice(2);
		};
	});
	await act();
	const frames = (await w.evaluate(() => window.__stopPerf())).sort((a, b) => a - b);
	const at = (share) => frames[Math.min(frames.length - 1, Math.floor(frames.length * share))];
	const result = {
		frames: frames.length,
		typical: +at(0.5).toFixed(1),
		slow5: +at(0.95).toFixed(1),
		worst: +frames.at(-1).toFixed(1),
		late: +((100 * frames.filter((ms) => ms > 34).length) / frames.length).toFixed(1),
	};
	console.log(`${name.padEnd(26)} typical ${result.typical} ms, slowest 5% ${result.slow5} ms, worst ${result.worst} ms, ${result.late}% over 34 ms`);
	return result;
}

const results = {};
await t.step("measure", async () => {
	const box = await w.locator("[aria-label=Timeline]").first().boundingBox();
	const x = box.x + box.width / 2;
	const lane = await w.locator("[data-element-id]").last().boundingBox();
	const y = lane.y + lane.height / 2;
	await w.mouse.move(x, y);
	await w.waitForTimeout(1500);
	const cdp = process.env.PROFILE ? await w.context().newCDPSession(w) : null;
	if (cdp) {
		await cdp.send("Profiler.enable");
		await cdp.send("Profiler.start");
	}
	results.zoom = await measure("zoom in and out", async () => {
		await w.keyboard.down("Control");
		for (let i = 0; i < 24; i++) await w.mouse.wheel(0, i < 12 ? -60 : 60);
		await w.keyboard.up("Control");
	});
	results.scroll = await measure("scroll sideways", async () => {
		for (let i = 0; i < 40; i++) await w.mouse.wheel(i < 20 ? 160 : -160, 0);
	});
	results.skim = await measure("move over the clips", async () => {
		for (let i = 0; i < 60; i++) await w.mouse.move(box.x + 160 + (i * (box.width - 260)) / 60, y);
	});
	results.play = await measure("play", async () => {
		await callTool("set_playhead", { time: 0 });
		await callTool("playback", { action: "play" });
		await w.waitForTimeout(4000);
		await callTool("playback", { action: "pause" });
	});
	if (cdp) {
		const { profile } = await cdp.send("Profiler.stop");
		writeFileSync(path.join(t.out, "profile.cpuprofile"), JSON.stringify(profile));
	}
});
writeFileSync(path.join(t.out, "perf.json"), JSON.stringify(results, null, 2));
await t.finish();
