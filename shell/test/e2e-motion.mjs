// Time, tracking, depth and nesting in the real app: speed ramps, playing
// backwards, slow motion and everything else that changes which picture a clip
// shows. The test film has a white bar that says exactly which moment it is.
//
//   AS_TIMELINE_DEV_URL=http://127.0.0.1:3111 node test/e2e-motion.mjs
//   node test/e2e-motion.mjs --packaged "<path to exe>"

import assert from "node:assert/strict";
import path from "node:path";
import { difference, ffmpeg, sharp, start } from "./harness.mjs";

const { callTool, step, frame, finish, shot, fixtures, out, window } = await start("motion");
const at = (name) => path.join(fixtures, name);
const near = (actual, expected, by, what) => assert.ok(Math.abs(actual - expected) <= by, `${what}: ${actual}, expected ${expected}`);
const allClips = async () => (await callTool("get_timeline")).tracks.flatMap((track) => track.clips);

const LENGTH = 3;
const PIXELS_PER_SECOND = 200;
// Silent for the first half, a tone in the second.
ffmpeg(
	...["-f", "lavfi", "-i", `color=c=black:s=640x360:r=30:d=${LENGTH}`],
	...["-f", "lavfi", "-i", `color=c=white:s=20x360:r=30:d=${LENGTH}`],
	...["-f", "lavfi", "-i", `aevalsrc='0.4*sin(2*PI*440*t)*gt(t,${LENGTH / 2})':s=48000:d=${LENGTH}`],
	...["-filter_complex", `[0:v][1:v]overlay=x='${PIXELS_PER_SECOND}*t':y=0:shortest=1[v]`],
	...["-map", "[v]", "-map", "2:a", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-g", 45, "-c:a", "aac", at("bar.mp4")],
);

/** The moment of the film a picture shows, from where the bar is. */
function filmTime({ data, info }, { row = 0.5 } = {}) {
	const y = Math.round(row * (info.height - 1));
	let [sum, weight] = [0, 0];
	for (let x = 0; x < info.width; x++) {
		const value = Math.max(0, data[(y * info.width + x) * 3] - 24);
		sum += value * (x + 0.5);
		weight += value;
	}
	if (weight < 200) return Number.NaN;
	return ((sum / weight) * (640 / info.width) - 10) / PIXELS_PER_SECOND;
}
const shownAt = async (time) => filmTime(await frame(time));

/** How loud a stretch is, from its samples: 0 to 1. */
async function loudness(from, to) {
	const { media } = await callTool("listen", { start: from, end: to, sound: true });
	const wav = Buffer.from(media.find(({ mimeType }) => mimeType === "audio/wav").base64, "base64");
	const start = wav.indexOf("data") + 8;
	let sum = 0;
	const count = (wav.length - start) >> 1;
	for (let i = 0; i < count; i++) sum += (wav.readInt16LE(start + i * 2) / 32768) ** 2;
	return Math.sqrt(sum / count);
}

/** Where a ramp should be, worked out the slow way. */
function playRamp(points, seconds) {
	const span = points.map(({ at: share, speed }) => ({ at: share * LENGTH, speed }));
	let left = seconds;
	for (let i = 1; i < span.length; i++) {
		const [from, to] = [span[i - 1], span[i]];
		const time = (2 * (to.at - from.at)) / (from.speed + to.speed);
		if (left > time) {
			left -= time;
			continue;
		}
		let source = from.at;
		const steps = 2000;
		for (let s = 0; s < steps; s++) {
			const u = ((s + 0.5) / steps) * (left / time);
			source += ((from.speed + (to.speed - from.speed) * u * u * (3 - 2 * u)) * left) / steps;
		}
		return source;
	}
	return span.at(-1).at;
}

let mediaId;
let clip;
const fresh = async () => {
	for (const { id } of await allClips()) await callTool("delete_clips", { elementIds: [id] });
	clip = await callTool("add_clip", { mediaId });
	return clip;
};

await step("a project with the test film", async () => {
	await callTool("create_project", { name: "Motion", width: 640, height: 360, fps: 30 });
	const { imported } = await callTool("import_media", { paths: [at("bar.mp4")] });
	mediaId = imported[0].mediaId;
	await fresh();
	near(await shownAt(1), 1, 0.02, "plain playback");
});

await step("jumping ahead lands on the exact picture, at any speed", async () => {
	// 1.1667 + 0.0333 is a hair more than 1.2: one picture early, if nobody watches out.
	for (let n = 2; n < 88; n += 5) near(await shownAt(n / 30), n / 30, 0.02, `picture ${n}`);
	await callTool("update_clip", { elementId: clip.id, speed: 2 });
	for (let n = 1; n < 44; n += 2) near(await shownAt(n / 30), (2 * n) / 30, 0.02, `picture ${2 * n} at double speed`);
	await fresh();
});

const RAMP = [
	{ at: 0, speed: 1 },
	{ at: 0.4, speed: 3 },
	{ at: 0.6, speed: 0.4 },
	{ at: 1, speed: 1 },
];
await step("a speed ramp shows the right moment all the way through", async () => {
	const ramped = await callTool("update_clip", { elementId: clip.id, speedRamp: RAMP });
	const length = RAMP.slice(1).reduce((sum, { at: share, speed }, i) => sum + (2 * (share - RAMP[i].at) * LENGTH) / (speed + RAMP[i].speed), 0);
	near(ramped.duration, length, 0.02, "length");
	for (const share of [0.1, 0.3, 0.5, 0.7, 0.9]) {
		const time = Math.round(share * length * 30) / 30;
		near(await shownAt(time), playRamp(RAMP, time), 0.04, `at ${time.toFixed(2)} s`);
	}
	return `${length.toFixed(2)} s`;
});

await step("cutting and trimming inside a ramp leaves the pictures where they were", async () => {
	const times = [0.4, 0.9, 1.2, 1.6, 2];
	const before = [];
	for (const time of times) before.push(await shownAt(time));
	await callTool("split_clip", { elementId: clip.id, time: 0.8 });
	for (const [i, time] of times.entries()) near(await shownAt(time), before[i], 0.02, `after the cut, at ${time} s`);
	await callTool("undo");
});

await step("backwards: last picture first, and the sound with it", async () => {
	await fresh();
	const turned = await callTool("update_clip", { elementId: clip.id, reverse: true });
	assert.equal(turned.reverse, true);
	near(turned.duration, LENGTH, 0.05, "length");
	for (const time of [0, 0.5, 0.53, 0.57, 1, 1.7, 2.9]) near(await shownAt(time), turned.duration - time - 1 / 30, 0.045, `at ${time} s`);
	// The film is silent first; turned round, it ends silent.
	assert.ok((await loudness(0.2, 1.3)) > (await loudness(1.7, 2.8)) + 0.05, "the tone comes first");
});

await step("slow motion: repeated, blended and smooth", async () => {
	await fresh();
	await callTool("update_clip", { elementId: clip.id, speed: 0.25 });
	const walk = async (slowMotion) => {
		await callTool("update_clip", { elementId: clip.id, slowMotion });
		const times = [];
		for (let i = 0; i < 9; i++) times.push(await shownAt(4 + i / 30));
		return times.slice(1).map((time, i) => (time - times[i]) * 120);
	};
	const off = await walk("off");
	assert.ok(off.filter((move) => Math.abs(move) < 0.3).length >= 5, `pictures should repeat: ${off.map((m) => m.toFixed(1))}`);
	const smooth = await walk("smooth");
	for (const move of smooth) near(move, 1, 0.45, `every picture moves a quarter frame (${smooth.map((m) => m.toFixed(2))})`);
	const sharp3 = await frame(4 + 2 / 30, "smooth");
	const bright = Math.max(...Array.from({ length: 320 }, (_, x) => sharp3.at(x / 319, 0.5)[0]));
	assert.ok(bright > 200, `the bar should stay solid, got ${bright}`);
	return smooth.map((move) => move.toFixed(2)).join(" ");
});

await step("two clips of one file at once each show their own moment", async () => {
	await fresh();
	const { id } = await callTool("add_track", { type: "video" }).catch(() => ({}));
	const over = await callTool("add_clip", { mediaId, start: 0, ...(id && { trackId: id }) });
	await callTool("update_clip", { elementId: over.id, sourceStart: 1.5 });
	const style = { elementId: over.id };
	await callTool("update_clip", { ...style, scale: 0.5, y: -90 });
	for (const time of [0.2, 0.3, 0.4, 0.9]) {
		const picture = await frame(time);
		near(filmTime(picture, { row: 0.9 }), time, 0.03, `the lower clip at ${time} s`);
	}
});

await finish();
