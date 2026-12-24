// Checks sound in the real app: exports the edit, decodes the file with ffmpeg
// and measures it. Some steps call the audio tools through a hook, so this needs
// `next dev` or a build made with AS_TIMELINE_TEST=1:
//
//   AS_TIMELINE_DEV_URL=http://127.0.0.1:3111 node test/e2e-audio.mjs
//   ... node test/e2e-audio.mjs --only=mixer      just the steps with that word

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { ffmpeg, start } from "./harness.mjs";

const RATE = 48_000;
const only = process.argv.find((argument) => argument.startsWith("--only="))?.slice(7);
const { window, callTool, step: runStep, finish, out, fixtures, shot } = await start("audio");
const step = async (title, run) => {
	if (!only || title.includes(only)) await runStep(title, run);
};

// ---- Test sounds -----------------------------------------------------------

function writeWav(file, channels, rate = RATE) {
	const length = channels[0].length;
	const data = Buffer.alloc(44 + length * channels.length * 2);
	data.write("RIFF", 0);
	data.writeUInt32LE(data.length - 8, 4);
	data.write("WAVEfmt ", 8);
	data.writeUInt32LE(16, 16);
	data.writeUInt16LE(1, 20);
	data.writeUInt16LE(channels.length, 22);
	data.writeUInt32LE(rate, 24);
	data.writeUInt32LE(rate * channels.length * 2, 28);
	data.writeUInt16LE(channels.length * 2, 32);
	data.writeUInt16LE(16, 34);
	data.write("data", 36);
	data.writeUInt32LE(data.length - 44, 40);
	for (let i = 0; i < length; i++) {
		channels.forEach((samples, channel) => {
			const value = Math.max(-1, Math.min(1, samples[i]));
			data.writeInt16LE(Math.round(value * 32767), 44 + (i * channels.length + channel) * 2);
		});
	}
	writeFileSync(file, data);
}

const sound = (seconds, at) =>
	Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => at(i / RATE, i));
const tone = (frequency, seconds, gain = 0.25) =>
	sound(seconds, (t) => gain * Math.sin(2 * Math.PI * frequency * t));

/** Buzzing syllables between the given seconds, nearly silent elsewhere. */
function speech(seconds, spoken) {
	let phase = 0;
	let seed = 7;
	return sound(seconds, (t) => {
		seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
		const room = (seed / 2 ** 31 - 1) * 0.0008;
		if (!spoken.some(([from, to]) => t >= from && t < to)) return room;
		phase += (2 * Math.PI * (130 + 25 * Math.sin(2 * Math.PI * 0.7 * t))) / RATE;
		const syllable = 0.25 + 0.75 * Math.max(0, Math.sin(2 * Math.PI * 4 * t)) ** 1.5;
		let value = 0;
		for (let harmonic = 1; harmonic <= 14; harmonic++) value += Math.sin(phase * harmonic) / harmonic;
		return room + value * 0.2 * syllable;
	});
}

const file = (name) => path.join(fixtures, name);
const stereo = (samples) => [samples, samples];

writeWav(file("tone440.wav"), stereo(tone(440, 8)));
writeWav(file("tone1000.wav"), stereo(tone(1000, 8)));
const chord = [100, 1000, 8000].map((frequency) => tone(frequency, 6, 0.15));
writeWav(file("chord.wav"), stereo(chord[0].map((value, i) => value + chord[1][i] + chord[2][i])));
writeWav(file("loud.wav"), stereo(sound(12, (t) => Math.sin(2 * Math.PI * 220 * t) * (Math.floor(t) % 2 ? 0.95 : 0.3))));
writeWav(file("talk.wav"), stereo(speech(12, [[1, 4], [6, 9]])));
const click = sound(5, (t) => (t >= 1 && t < 1.002 ? 0.8 * Math.sin(2 * Math.PI * 2000 * (t - 1)) : 0));
writeWav(file("click.wav"), stereo(click));
writeWav(file("beat.wav"), stereo(sound(16, (t) => {
	const since = (t - 0.25 + 0.5) % 0.5;
	return t < 0.25 ? 0 : 0.7 * Math.exp(-since * 45) * Math.sin(2 * Math.PI * 180 * since);
})));
ffmpeg("-i", file("click.wav"), "-c:a", "libmp3lame", "-b:a", "192k", file("click.mp3"));
ffmpeg("-i", file("click.wav"), "-c:a", "aac", "-b:a", "192k", file("click.m4a"));
ffmpeg("-i", file("click.wav"), "-c:a", "libopus", "-b:a", "160k", file("click.ogg"));
const movie = (color, audio, seconds, name) =>
	ffmpeg("-f", "lavfi", "-i", `color=c=${color}:size=320x180:rate=30`, "-i", file(audio), "-t", seconds, "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "256k", file(name));
movie("red", "tone440.wav", 8, "red.mp4");
movie("blue", "tone1000.wav", 8, "blue.mp4");
movie("green", "talk.wav", 12, "talk.mp4");

// ---- Measuring -------------------------------------------------------------

function decode(source) {
	const raw = execFileSync(
		"ffmpeg",
		["-hide_banner", "-loglevel", "error", "-i", source, "-vn", "-ac", "2", "-ar", RATE, "-f", "f32le", "-"],
		{ maxBuffer: 1 << 30 },
	);
	const both = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
	const channel = (offset) => Float32Array.from({ length: both.length / 2 }, (_, i) => both[i * 2 + offset]);
	return { left: channel(0), right: channel(1), seconds: both.length / 2 / RATE };
}

/** Amplitude in dB of one frequency between two seconds. */
function level(samples, frequency, from, to) {
	let re = 0;
	let im = 0;
	const [first, last] = [Math.round(from * RATE), Math.round(to * RATE)];
	for (let i = first; i < last; i++) {
		const phase = (2 * Math.PI * frequency * i) / RATE;
		re += samples[i] * Math.cos(phase);
		im += samples[i] * Math.sin(phase);
	}
	return 20 * Math.log10((2 * Math.hypot(re, im)) / (last - first) + 1e-9);
}

function rms(samples, from, to) {
	let sum = 0;
	const [first, last] = [Math.round(from * RATE), Math.round(to * RATE)];
	for (let i = first; i < last; i++) sum += samples[i] ** 2;
	return 10 * Math.log10(sum / (last - first) + 1e-12);
}

const near = (actual, expected, tolerance, what) =>
	assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual.toFixed(2)}, expected ${expected} ±${tolerance}`);
const show = (value) => value.toFixed(1);


// ---- Driving the app -------------------------------------------------------

let project = 0;
async function open(files) {
	await callTool("create_project", { name: `Audio ${++project}`, width: 320, height: 180, fps: 30 });
	const result = await callTool("import_media", { paths: files.map(file) });
	await window.waitForFunction(() => window.__asTimelineAudio, null, { timeout: 60_000 });
	const media = result.imported ?? result.media ?? result;
	return media.map((item) => item.id ?? item.mediaId);
}

const add = async (mediaId, options = {}) => {
	const clip = await callTool("add_clip", { mediaId, ...options });
	return clip.elementId ?? clip.id ?? clip.clip?.id;
};

const exports = {};
async function render(name) {
	const target = path.join(out, name);
	await callTool("export_video", { path: target, quality: "high", overwrite: true });
	exports[name] = target;
	return decode(target);
}

const audio = (name, ...args) =>
	window.evaluate(([name, args]) => window.__asTimelineAudio[name](...args), [name, args]);

const setParams = (elementId, params) =>
	window.evaluate(([elementId, params]) => {
		const { editor } = window.__asTimelineAudio;
		const { overlay, main, audio } = editor.scenes.getActiveScene().tracks;
		const track = [...overlay, main, ...audio].find(({ elements }) => elements.some(({ id }) => id === elementId));
		const element = track.elements.find(({ id }) => id === elementId);
		editor.timeline.updateElements({
			updates: [{ trackId: track.id, elementId, patch: { params: { ...element.params, ...params } } }],
		});
	}, [elementId, params]);

const tracks = () =>
	window.evaluate(() => {
		const { overlay, main, audio } = window.__asTimelineAudio.editor.scenes.getActiveScene().tracks;
		return JSON.parse(JSON.stringify({ overlay, main, audio }));
	});

const mixWav = async (options, name) => {
	const base64 = await window.evaluate(async (options) => {
		const bytes = await window.__asTimelineAudio.renderMix(options);
		let text = "";
		for (let i = 0; i < bytes.length; i += 32_768) text += String.fromCharCode(...bytes.subarray(i, i + 32_768));
		return btoa(text);
	}, options);
	const target = path.join(out, name);
	writeFileSync(target, Buffer.from(base64, "base64"));
	return decode(target);
};

const largestDifference = (a, b) => {
	let most = 0;
	for (let i = 0; i < Math.min(a.length, b.length); i++) most = Math.max(most, Math.abs(a[i] - b[i]));
	return most;
};

// ---- Steps -----------------------------------------------------------------

await step("an untouched clip is exported sample for sample", async () => {
	const [id] = await open(["tone440.wav"]);
	await add(id);
	const exported = await render("plain.wav");
	const source = decode(file("tone440.wav"));
	const difference = largestDifference(exported.left, source.left);
	assert.ok(difference <= 1.01 / 32768, `differs by ${difference}`);
	near(exported.seconds, 8, 0.05, "length");
	return `largest difference ${difference.toExponential(1)}`;
});

await step("mp3, m4a and opus start exactly where they should", async () => {
	const found = [];
	for (const name of ["click.wav", "click.mp3", "click.m4a", "click.ogg"]) {
		const [id] = await open([name]);
		await add(id);
		const { left } = await mixWav({}, `${name}.wav`);
		const peak = left.reduce((most, value) => Math.max(most, value), 0);
		const first = left.findIndex((value) => value > peak * 0.5);
		found.push(`${name.slice(6)} ${first - RATE}`);
		assert.ok(Math.abs(first - RATE) <= 60, `${name} is ${first - RATE} samples off`);
	}
	return `samples from 1 s: ${found.join(", ")}`;
});

await step("fades and pan", async () => {
	const [id] = await open(["tone440.wav"]);
	const clip = await add(id);
	await setParams(clip, { "audio.fadeIn": 2, "audio.fadeOut": 2, "audio.fadeOutCurve": "linear", "audio.pan": -100 });
	const { left, right } = await render("fades.wav");
	const full = level(left, 440, 3, 5);
	near(full, -12.04 + 3.01, 0.1, "left, both channels folded in");
	assert.ok(rms(right, 0, 8) < -100, `right channel is ${rms(right, 0, 8)} dB`);
	near(level(left, 440, 0.95, 1.05) - full, -3.01, 0.1, "halfway through the smooth fade in");
	near(level(left, 440, 6.95, 7.05) - full, -6.02, 0.1, "halfway through the straight fade out");
	near(level(left, 440, 0.0, 0.05) - full, -34, 3, "start of the fade in");
	return `mid fade in ${show(level(left, 440, 0.95, 1.05) - full)} dB, mid fade out ${show(level(left, 440, 6.95, 7.05) - full)} dB`;
});

await step("EQ and cuts", async () => {
	const [id] = await open(["chord.wav"]);
	const clip = await add(id);
	await setParams(clip, { "audio.eq.low": 6, "audio.eq.mid": -9, "audio.highCut": 4000 });
	const { left } = await render("eq.wav");
	const change = (frequency) => level(left, frequency, 2, 5) - 20 * Math.log10(0.15);
	near(change(100), 3.6, 1.2, "100 Hz");
	near(change(1000), -9, 0.5, "1 kHz");
	near(change(8000), -26.5, 2, "8 kHz through a 4 kHz cut");
	return `100 Hz ${show(change(100))}, 1 kHz ${show(change(1000))}, 8 kHz ${show(change(8000))} dB`;
});

await step("pitch shift, whole and in part", async () => {
	const [id] = await open(["tone440.wav"]);
	const clip = await add(id);
	await setParams(clip, { "audio.pitch": 12 });
	const readings = [];
	for (const [name, options, from, to] of [["pitch.wav", {}, 2, 6], ["pitch-part.wav", { start: 3, end: 6 }, 0.1, 2.9]]) {
		const target = path.join(out, name);
		await callTool("export_video", { path: target, overwrite: true, ...options });
		const { left, seconds } = decode(target);
		near(seconds, options.end ? 3 : 8, 0.05, "length");
		near(rms(left, from, to), -15.05, 0.5, "loudness is kept");
		near(level(left, 880, from, to), -12.04, 1, "an octave up");
		assert.ok(level(left, 440, from, to) < -45, `440 Hz is still at ${show(level(left, 440, from, to))} dB`);
		readings.push(show(level(left, 880, from, to)));
	}
	return `880 Hz at ${readings.join(" and ")} dB`;
});

await step("sound cross-fades under a video transition", async () => {
	const [red, blue] = await open(["red.mp4", "blue.mp4"]);
	await add(red, { duration: 4, sourceStart: 1 });
	const second = await add(blue, { duration: 4, sourceStart: 1 });
	await callTool("set_transition", { elementId: second, type: "fade", duration: 1 });
	const { left } = await render("crossfade.mp4");
	const curve = [-0.5, -0.05, 0.25, 0.5, 0.75, 1.05, 1.5].map((at) => ({
		at,
		red: level(left, 440, 4 + at - 0.04, 4 + at + 0.04) + 12.04,
		blue: level(left, 1000, 4 + at - 0.04, 4 + at + 0.04) + 12.04,
	}));
	const text = curve.map(({ at, red: a, blue: b }) => `${at}s ${show(a)}/${show(b)}`).join(", ");
	const mid = curve[3];
	near(mid.red, -3, 1, `outgoing at the middle (${text})`);
	near(mid.blue, -3, 1, `incoming at the middle (${text})`);
	near(curve[0].red, 0, 0.5, "outgoing before");
	near(curve[6].blue, 0, 0.5, "incoming after");
	assert.ok(curve[6].red < -35 && curve[0].blue < -35, text);
	for (const { at, red: a, blue: b } of curve) {
		near(10 * Math.log10(10 ** (a / 10) + 10 ** (b / 10)), 0, 0.6, `power at ${at}s (${text})`);
	}
	return text;
});

await step("track volume, pan, mute, solo and master", async () => {
	const [a, b] = await open(["tone440.wav", "tone1000.wav"]);
	await add(a, { start: 0 });
	await add(b, { start: 0 });
	const [first, second] = (await audio("readMixer")).tracks.filter(({ type }) => type === "audio");
	const both = await render("two.wav");
	near(level(both.left, 440, 2, 6), -12.04, 0.1, "440 Hz");
	near(level(both.left, 1000, 2, 6), -12.04, 0.1, "1 kHz");

	await audio("setTrackAudio", { trackId: first.id, volumeDb: -6, pan: 100 });
	await audio("setMasterVolume", { volumeDb: -4 });
	const mixed = await render("mixed.wav");
	const names = Object.fromEntries((await tracks()).audio.map((track) => [track.id, track.elements[0].name]));
	const [quiet, loud] = names[first.id].includes("440") ? [440, 1000] : [1000, 440];
	near(level(mixed.right, quiet, 2, 6), -12.04 - 6 - 4 + 3.01, 0.1, "lowered and panned right");
	assert.ok(level(mixed.left, quiet, 2, 6) < -80, "nothing left on the left");
	near(level(mixed.left, loud, 2, 6), -16.04, 0.1, "other track through the master");

	await audio("setTrackAudio", { trackId: first.id, solo: true });
	const solo = await render("solo.wav");
	assert.ok(level(solo.left, loud, 2, 6) < -80 && level(solo.right, loud, 2, 6) < -80, "soloed out");
	near(level(solo.right, quiet, 2, 6), -19.03, 0.1, "soloed track");

	for (let i = 0; i < 3; i++) await callTool("undo", {});
	const mixer = await audio("readMixer");
	assert.equal(mixer.masterVolumeDb, 0);
	assert.ok(mixer.tracks.every(({ volumeDb, pan, solo: on }) => volumeDb === 0 && pan === 0 && !on));
	await audio("setTrackAudio", { trackId: second.id, muted: true });
	const muted = await render("muted.wav");
	assert.ok(level(muted.left, loud, 2, 6) < -80, "muted track");
	return "exported levels match the mixer, three undos restore it";
});

await step("music ducks under speech", async () => {
	const [talk, music] = await open(["talk.wav", "tone440.wav"]);
	const voice = await add(talk, { start: 0 });
	const song = await add(music, { start: 0 });
	const before = await tracks();
	const result = await audio("autoDuck", { amountDb: 12 });
	assert.deepEqual(result.musicIds, [song], "picks the music by itself");
	const { audio: after } = await tracks();
	const keys = after.flatMap((track) => track.elements).find(({ id }) => id === song).animations.volume.keys;
	await callTool("update_clip", { elementId: voice, muted: true });
	const { left } = await render("ducked.wav");
	const drop = level(left, 440, 2, 3.5) - level(left, 440, 0.1, 0.6);
	const back = level(left, 440, 5, 5.6) - level(left, 440, 0.1, 0.6);
	near(drop, -12, 0.3, "under speech");
	near(back, 0, 0.3, "between sentences");
	await callTool("undo", {});
	await callTool("undo", {});
	assert.deepEqual(await tracks(), before, "one undo takes the ducking off");
	return `${keys.length} keyframes, ${show(drop)} dB under speech, ${show(back)} dB between`;
});

await step("removing silences cuts picture and separated sound together", async () => {
	const [talk, music] = await open(["talk.mp4", "tone440.wav"]);
	const clip = await add(talk);
	await add(music, { start: 9 });
	await window.evaluate((elementId) => {
		const { editor } = window.__asTimelineAudio;
		editor.timeline.toggleSourceAudioSeparation({ trackId: editor.scenes.getActiveScene().tracks.main.id, elementId });
	}, clip);
	const before = await tracks();
	const separated = before.audio.flatMap((track) => track.elements).find(({ name }) => name.includes("talk"));
	const { cuts, removedSeconds } = await audio("removeSilences", { elementIds: [separated.id] });
	const after = await tracks();
	const sounds = after.audio.flatMap((track) => track.elements);
	const pictures = after.main.elements;
	const voice = sounds.filter(({ name }) => name.includes("talk"));
	const place = ({ startTime, duration, trimStart }) => [startTime, duration, trimStart];
	assert.deepEqual(voice.map(place), pictures.map(place), "sound and picture stay in step");
	assert.ok(pictures.every(({ startTime }) => startTime % 4000 === 0), "cuts land on frames");
	pictures.slice(1).forEach((piece, i) => assert.equal(piece.startTime, pictures[i].startTime + pictures[i].duration, "no gaps"));
	assert.equal(cuts, 3);
	near(removedSeconds, 5.4, 0.35, "seconds removed");
	const song = sounds.find(({ name }) => name.includes("440"));
	assert.ok(song.startTime < 9 * 120_000, "music further on moves along");
	await window.evaluate((id) => {
		const { editor } = window.__asTimelineAudio;
		const track = editor.scenes.getActiveScene().tracks.audio.find(({ elements }) => elements.some((element) => element.id === id));
		editor.timeline.toggleTrackMute({ trackId: track.id });
	}, song.id);
	const { left } = await render("tight.wav");
	const talking = (pictures.at(-1).startTime + pictures.at(-1).duration) / 120_000;
	const quietest = Array.from({ length: Math.floor(talking / 0.25) - 1 }, (_, i) => rms(left, i * 0.25, (i + 2) * 0.25));
	assert.ok(Math.min(...quietest) > -45, `still a pause of 0.5 s at ${Math.min(...quietest)} dB`);
	let jump = 0;
	for (let i = 1; i < talking * RATE; i++) jump = Math.max(jump, Math.abs(left[i] - left[i - 1]));
	await callTool("undo", {});
	await callTool("undo", {});
	assert.deepEqual(await tracks(), before, "one undo brings everything back");
	return `${cuts} pauses, ${removedSeconds.toFixed(2)} s removed, talk is ${talking.toFixed(2)} s`;
});

await step("matching loudness is what ffmpeg measures in the exported file", async () => {
	const [talk, song] = await open(["talk.wav", "tone440.wav"]);
	await add(talk, { start: 0 });
	await add(song, { start: 0 });
	const readings = [];
	for (const targetLufs of [-23, -16]) {
		const result = await audio("normalizeMix", { targetLufs });
		await render("matched.wav");
		const text = execFileSync("cmd", ["/c", `ffmpeg -hide_banner -nostats -i "${exports["matched.wav"]}" -af ebur128 -f null - 2>&1`], { encoding: "utf8", windowsVerbatimArguments: true });
		const measured = Number(text.slice(text.lastIndexOf("Integrated loudness")).match(/I:\s+(-?[\d.]+) LUFS/)[1]);
		near(measured, targetLufs, 0.3, "ffmpeg reads");
		readings.push(`${show(result.before)} → ${measured}`);
	}
	return readings.join(", ");
});

await step("beats become markers", async () => {
	const [beat] = await open(["beat.wav"]);
	const clip = await add(beat);
	const { bpm, markers } = await audio("addBeatMarkers", { elementIds: [clip] });
	near(bpm, 120, 1, "tempo");
	const times = await window.evaluate(() => window.__asTimelineAudio.editor.scenes.getActiveScene().bookmarks.map(({ time }) => time / 120_000));
	assert.ok(markers >= 28, `${markers} markers`);
	const worst = Math.max(...times.map((time) => Math.abs(((time - 0.25 + 0.25) % 0.5) - 0.25)));
	assert.ok(worst < 0.04, `a marker is ${worst} s off the beat`);
	await callTool("undo", {});
	assert.equal(await window.evaluate(() => window.__asTimelineAudio.editor.scenes.getActiveScene().bookmarks.length), 0);
	return `${bpm.toFixed(1)} BPM, ${markers} markers, worst ${(worst * 1000).toFixed(0)} ms off`;
});

await step("export in pieces equals one piece, limiter and tails included", async () => {
	const [loud, talk] = await open(["loud.wav", "talk.wav"]);
	const a = await add(loud, { start: 0 });
	const b = await add(talk, { start: 0 });
	await setParams(a, { volume: 4, "audio.reverb.mix": 30 });
	await setParams(b, { "audio.compressor.enabled": true, "audio.delay.mix": 40 });
	const compareWithWhole = () => window.evaluate(async () => {
		const { editor, renderTimelineAudio, createTimelineAudioBuffer } = window.__asTimelineAudio;
		const { tracks } = editor.scenes.getActiveScene();
		const mediaAssets = editor.media.getAssets();
		const duration = editor.timeline.getTotalDuration();
		const whole = await createTimelineAudioBuffer({ tracks, mediaAssets, duration });
		const compare = async (start, end, chunkSeconds) => {
			let offset = Math.round((start / 120_000) * 48_000);
			let worst = 0;
			let chunks = 0;
			for await (const chunk of renderTimelineAudio({ tracks, mediaAssets, start, end, chunkSeconds })) {
				chunks++;
				for (const channel of [0, 1]) {
					const [part, all] = [chunk.getChannelData(channel), whole.getChannelData(channel)];
					for (let i = 0; i < part.length; i++) worst = Math.max(worst, Math.abs(part[i] - all[offset + i]));
				}
				offset += chunk.length;
			}
			return { worst, chunks, end: offset };
		};
		let peak = 0;
		for (const sample of whole.getChannelData(0)) peak = Math.max(peak, Math.abs(sample));
		return { peak, length: whole.length, small: await compare(0, duration, 1.37), part: await compare(6 * 120_000, duration, 2) };
	});
	const result = await compareWithWhole();
	assert.ok(result.peak > 0.9 && result.peak <= 0.9801, `peak ${result.peak}`);
	assert.equal(result.small.end, result.length);
	assert.ok(result.small.worst < 2e-4, `pieces differ by ${result.small.worst}`);
	await setParams(b, { "audio.pitch": 3 });
	const pitched = await compareWithWhole();
	assert.ok(pitched.small.worst < 2e-4, `pitched pieces differ by ${pitched.small.worst}`);
	assert.ok(result.part.worst < 2e-4, `a part differs by ${result.part.worst}`);
	return `${result.small.chunks} pieces differ by ${result.small.worst.toExponential(1)}, a part from 6 s by ${result.part.worst.toExponential(1)}, peak ${result.peak.toFixed(3)}`;
});

await step("the limiter only touches what is too loud, from the first sample", async () => {
	const [loud] = await open(["loud.wav"]);
	const clip = await add(loud);
	await setParams(clip, { volume: 4 });
	const { left } = await render("limited.wav");
	const source = decode(file("loud.wav")).left;
	const gain = 10 ** (4 / 20);
	let quiet = 0;
	for (let i = 0; i < RATE * 0.99; i++) quiet = Math.max(quiet, Math.abs(left[i] - source[i] * gain));
	const peak = left.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
	assert.ok(quiet < 1e-3, `the quiet first second differs by ${quiet}`);
	assert.ok(peak <= 0.981, `peak ${peak}`);
	near(level(left, 220, 1.2, 1.8), 20 * Math.log10(0.98), 0.6, "loud second");
	return `first second differs by ${quiet.toExponential(1)}, peak ${peak.toFixed(3)}`;
});

await step("what plays is what is exported", async () => {
	const [talk, song] = await open(["talk.wav", "tone440.wav"]);
	const a = await add(talk, { start: 0 });
	const b = await add(song, { start: 0.5 });
	await setParams(a, { "audio.eq.high": 5, "audio.reverb.mix": 25, "audio.compressor.enabled": true });
	// No pitch shift here: where its splices fall depends on where playback
	// starts, so it sounds the same but isn't the same sample for sample.
	await setParams(b, { "audio.fadeIn": 1, "audio.pan": 40 });
	const [first] = (await audio("readMixer")).tracks.filter(({ type }) => type === "audio");
	await audio("setTrackAudio", { trackId: first.id, volumeDb: -3, pan: -30 });
	const result = await window.evaluate(async () => {
		const { editor, createMixGraph, createAudioMasteringChain, createTimelineAudioBuffer, scenePlan } = window.__asTimelineAudio;
		const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
		editor.playback.seek({ time: 1 * 120_000 });
		await wait(1500);
		// Notes down everything the live player schedules, then plays it again offline.
		const heard = [];
		const proto = AudioBufferSourceNode.prototype;
		const { start, connect } = proto;
		proto.connect = function (target, ...rest) {
			this.__target = target;
			return connect.call(this, target, ...rest);
		};
		proto.start = function (when, ...rest) {
			if (this.context instanceof AudioContext) heard.push({ when, buffer: this.buffer, target: this.__target, late: when < this.context.currentTime });
			return start.call(this, when, ...rest);
		};
		editor.playback.play();
		await wait(3000);
		const rate = heard[0].buffer.sampleRate;
		editor.playback.pause();
		Object.assign(proto, { start, connect });

		const plan = scenePlan();
		const { tracks } = editor.scenes.getActiveScene();
		const whole = await createTimelineAudioBuffer({ tracks, mediaAssets: editor.media.getAssets(), duration: editor.timeline.getTotalDuration(), sampleRate: rate });
		const voices = [...new Set(heard.map(({ target }) => target))];
		const origin = Math.min(...heard.map(({ when }) => Math.round(when * rate)));
		const context = new OfflineAudioContext(2, rate * 3, rate);
		const { input } = createAudioMasteringChain({ audioContext: context, destination: context.destination });
		const graph = createMixGraph({ context, destination: input });
		graph.update(plan);
		let gaps = 0;
		voices.forEach((voice, index) => {
			let at = null;
			for (const { when, buffer, target } of heard) {
				if (target !== voice) continue;
				const frame = Math.round(when * rate);
				if (at !== null && frame !== at) gaps++;
				at = frame + buffer.length;
				const node = context.createBufferSource();
				node.buffer = buffer;
				node.connect(graph.trackInput(plan.clips[index].trackId));
				node.start((frame - origin) / rate);
			}
		});
		const live = await context.startRendering();
		// The offline limiter adds its look-ahead; find where the two line up.
		const reference = whole.getChannelData(0);
		const played = live.getChannelData(0);
		let best = { error: Infinity, shift: 0 };
		const guess = Math.round(1 * rate);
		for (let shift = guess - 600; shift < guess + rate * 0.25; shift++) {
			let error = 0;
			for (let i = rate; i < rate + 2000; i += 7) error += Math.abs(played[i] - reference[i + shift]);
			if (error < best.error) best = { error, shift };
		}
		let worst = 0;
		for (const channel of [0, 1]) {
			const [a, b] = [live.getChannelData(channel), whole.getChannelData(channel)];
			for (let i = 1000; i < rate * 2.5; i++) worst = Math.max(worst, Math.abs(a[i] - b[i + best.shift]));
		}
		return { worst, gaps, late: heard.filter(({ late }) => late).length, voices: voices.length, startMs: editor.audio.getLastStartMs(), pieces: heard.length };
	});
	assert.equal(result.gaps, 0, "pieces join without gaps");
	assert.equal(result.late, 0, "nothing was scheduled too late");
	assert.equal(result.voices, 2);
	assert.ok(result.worst < 1e-3, `live and exported differ by ${result.worst}`);
	return `${result.pieces} pieces, largest difference ${result.worst.toExponential(1)}, first sound after ${result.startMs?.toFixed(0)} ms`;
});

await step("an agent can listen: description, sound and picture", async () => {
	const [talk, beat] = await open(["talk.wav", "beat.wav"]);
	await add(talk, { start: 0 });
	const description = await audio("describeAudio", {});
	assert.ok(description.silences.length >= 2, JSON.stringify(description.silences));
	near(description.silences.find(({ start }) => start > 1).start, 4, 0.15, "pause starts");
	const spoken = description.speech.perSecond;
	assert.ok(spoken[2] > 0.5 && spoken[7] > 0.5 && spoken[5] < 0.2, `speech per second ${spoken}`);
	await add(beat, { start: 0 });
	const both = await audio("describeAudio", { start: 2, end: 14 });
	near(both.duration, 12, 0.05, "duration");
	const png = await window.evaluate(async () => {
		const bytes = await window.__asTimelineAudio.renderSpectrogram({ start: 0, end: 12 });
		return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
	});
	writeFileSync(path.join(out, "spectrogram.png"), Buffer.from(png, "base64"));
	const small = await mixWav({ start: 1, end: 3, sampleRate: 16_000, channels: 1 }, "listen.wav");
	near(small.seconds, 2, 0.01, "length of the WAV");
	return `${JSON.stringify(description).length} characters, ${both.tempo.bpm} BPM, spectrogram.png`;
});

await step("renderMix equals the exported track of a video", async () => {
	const [red, talk] = await open(["red.mp4", "talk.wav"]);
	await add(red);
	await add(talk, { start: 0 });
	const exported = await render("both.mp4");
	const mix = await mixWav({}, "both.wav");
	for (const [from, to] of [[1, 3], [4.5, 5.5], [6, 8]]) near(rms(exported.left, from, to), rms(mix.left, from, to), 0.3, `level ${from}-${to}s`);
	let error = 0;
	for (let i = RATE; i < RATE * 7; i++) error += (exported.left[i] - mix.left[i]) ** 2;
	const residual = 10 * Math.log10(error / (RATE * 6)) - rms(mix.left, 1, 7);
	assert.ok(residual < -20, `AAC export differs by ${residual} dB`);
	return `what AAC changed is ${show(residual)} dB below the sound`;
});

await step("the mixer and the clip panel", async () => {
	for (const what of ["mixer", "clip"]) {
		await window.evaluate(async (what) => {
			const host = document.createElement("div");
			host.id = `test-${what}`;
			host.className = "bg-background text-foreground";
			host.style.cssText = `position:fixed;z-index:9999;left:20px;top:60px;overflow:auto;${what === "mixer" ? "width:640px;height:300px" : "width:300px;height:860px;left:700px"}`;
			document.body.append(host);
			await window.__asTimelineAudio.show(what, host);
		}, what);
	}
	await window.waitForSelector("#test-mixer [role=slider]");
	await window.evaluate(() => {
		const { editor } = window.__asTimelineAudio;
		editor.playback.seek({ time: 120_000 });
		editor.playback.play();
	});
	await window.waitForTimeout(1500);
	await shot("mixer-playing");
	const fader = window.locator("#test-mixer [role=slider][aria-label*=volume]").first();
	const before = (await audio("readMixer")).tracks[0].volumeDb;
	await fader.focus();
	await window.keyboard.press("ArrowDown");
	await window.keyboard.press("Shift+ArrowDown");
	const { tracks: strips } = await audio("readMixer");
	assert.equal(strips[0].volumeDb, before - 3.5, "arrow keys move the fader");
	await window.locator("#test-mixer button[aria-label^=Solo]").nth(1).click();
	assert.ok((await audio("readMixer")).tracks[1].solo);
	const loudness = await window.locator("#test-mixer dd").allTextContents();
	await shot("mixer");
	await window.evaluate(() => window.__asTimelineAudio.editor.playback.pause());
	return `readouts ${loudness.join(" / ")}`;
});

await finish();
