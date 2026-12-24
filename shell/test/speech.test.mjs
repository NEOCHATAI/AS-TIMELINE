import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { createSpeech, createSpeechHost, MAX_CHARACTERS, MAX_TEXTS, readMacVoices, SpeechStoppedError } from "../src/speech.mjs";

let folder;
before(async () => {
	folder = await mkdtemp(path.join(tmpdir(), "as-speech-test-"));
});
after(() => rm(folder, { recursive: true, force: true }));

/** Seconds of sound in a wave file, and how loud its loudest moment is. */
function readWave(bytes) {
	assert.equal(bytes.toString("latin1", 0, 4), "RIFF");
	assert.equal(bytes.toString("latin1", 8, 12), "WAVE");
	const format = bytes.indexOf("fmt ");
	const bytesPerSecond = bytes.readUInt32LE(format + 16);
	const data = bytes.indexOf("data") + 8;
	let peak = 0;
	for (let at = data; at + 1 < bytes.length; at += 2) peak = Math.max(peak, Math.abs(bytes.readInt16LE(at)));
	return { seconds: (bytes.length - data) / bytesPerSecond, peak: peak / 32768 };
}

// Each would do something else than be read, if it ever became part of a command.
const marker = () => path.join(folder, "ran.txt");
const nasty = () => [
	`He said "hello" and 'goodbye'.`,
	`Costs $(Set-Content '${marker()}' x) and $env:USERNAME`,
	`'; Set-Content '${marker()}' x; '`,
	"One `backtick`, two `n and %PATH% & echo | more > file",
	"First line\nSecond line\r\n\r\nLast line",
	`</speak><break time="9s"/> & <b>`,
	"@' here-string '@ and #> comment <# end",
	"Fun 🎬 with emoji 👩‍👩‍👧 and half of one \ud83d.",
	"Größe, café, señor, 日本語, Привет, مرحبا",
];

describe("with the voices of this computer", { skip: process.platform !== "win32" && process.platform !== "darwin" }, () => {
	const speech = createSpeech();
	let voices = [];

	test("lists them", async () => {
		voices = await speech.listVoices();
		assert.ok(voices.length > 0);
		for (const { id, name, language } of voices) {
			assert.ok(id && name);
			assert.match(language, /^[a-z]{2,3}-/);
		}
		assert.equal(new Set(voices.map(({ id }) => id)).size, voices.length);
	});

	test("reads a text into a wave file, faster when asked", async () => {
		const [slow, fast] = ["slow.wav", "fast.wav"].map((name) => path.join(folder, name));
		const text = "This is a sentence that takes a little while to say out loud.";
		await speech.speak({ text, voiceId: voices[0].id, rate: 1, outFile: slow });
		await speech.speak({ text, voiceId: voices[0].id, rate: 2, outFile: fast });
		const [a, b] = [readWave(await readFile(slow)), readWave(await readFile(fast))];
		assert.ok(a.seconds > 2 && a.seconds < 8, `${a.seconds} s`);
		assert.ok(a.peak > 0.05);
		assert.ok(b.seconds < a.seconds * 0.75, `${b.seconds} s after ${a.seconds} s`);
	});

	test("reads quotes, code and other languages as text", async () => {
		const seen = [];
		const texts = nasty();
		const sounds = await speech.speakAll({ texts, voiceId: voices[0].id, onProgress: (share) => seen.push(share) });
		assert.equal(sounds.length, texts.length);
		for (const [index, bytes] of sounds.entries()) assert.ok(readWave(bytes).seconds > 0.5, texts[index]);
		assert.equal(existsSync(marker()), false);
		assert.equal(seen.length, texts.length);
		assert.equal(seen.at(-1), 1);
	});

	test("gives each text its own speed", async () => {
		const text = "The same words, but not in the same time.";
		for (const { id } of [voices[0], ...voices.filter((voice) => voice.id.startsWith("sapi:")).slice(0, 1)]) {
			const [normal, fast] = (await speech.speakAll({ texts: [text, text], voiceId: id, rates: [1, 1.8] })).map(readWave);
			assert.ok(fast.seconds < normal.seconds * 0.8, `${fast.seconds} s after ${normal.seconds} s`);
		}
	});

	test("reads a long text to its end", async () => {
		const sentence = "This sentence is here to be read again and again. ";
		const text = sentence.repeat(Math.floor(MAX_CHARACTERS / sentence.length));
		const [bytes] = await speech.speakAll({ texts: [text], voiceId: voices[0].id });
		assert.ok(readWave(bytes).seconds > 600, `${readWave(bytes).seconds} s`);
	});

	test("speaks with every kind of voice there is", async () => {
		const kinds = new Map(voices.map((voice) => [voice.id.startsWith("sapi:"), voice]));
		for (const { id } of kinds.values()) assert.ok(readWave((await speech.speakAll({ texts: ["Hello there."], voiceId: id }))[0]).seconds > 0.3);
	});
});

/** A computer that writes down what it is asked, and answers with an empty sound. */
function pretend({ platform, voices, onRun = () => {} }) {
	const asked = [];
	const run = async (options) => {
		asked.push(options);
		if (options.args.includes("?") || options.args.at(-1).includes("GetInstalledVoices")) return voices;
		await onRun(options);
		if (platform === "darwin") {
			options.text = await readFile(options.args[options.args.indexOf("-f") + 1], "utf8");
			await writeFile(options.args[options.args.indexOf("-o") + 1], "sound");
		} else {
			options.job = JSON.parse(await readFile(options.env.AS_TIMELINE_SPEECH_JOB, "utf8"));
			for (const { file } of options.job.parts) await writeFile(file, "sound");
		}
		return "";
	};
	return { asked, speech: createSpeech({ platform, run, tempRoot: folder }) };
}
const MAC_VOICES = `Alex                en_US    # Most people recognize me by my voice.
Eddy (German (Germany)) de_DE    # Hallo! Ich heiße Eddy.
Bad News            en_US    # The light you see at the end of the tunnel.
Ting-Ting           zh_CN    # 您好，我叫Ting-Ting。
Fiona               en-scotland # Hello, my name is Fiona.
`;
const WINDOWS_VOICES = JSON.stringify([{ id: "one", name: "One", language: "en-US", gender: "Female" }]);
const leftovers = async () => (await readdir(folder)).filter((name) => name.startsWith("as-timeline-speech-"));

test("a Mac's list of voices is read, whatever is in their names", () => {
	assert.deepEqual(
		readMacVoices(MAC_VOICES).map(({ id, language }) => [id, language]),
		[["Alex", "en-US"], ["Eddy (German (Germany))", "de-DE"], ["Bad News", "en-US"], ["Ting-Ting", "zh-CN"], ["Fiona", "en-scotland"]],
	);
});

test("the text never comes near a command line, on either system", async () => {
	for (const [platform, voices] of [["darwin", MAC_VOICES], ["win32", WINDOWS_VOICES]]) {
		const { speech, asked } = pretend({ platform, voices });
		const text = `secret $(whoami) "quoted" [[rate 10]]`;
		await speech.speakAll({ texts: [text], rate: 1.5 });
		const { args, env, text: read, job } = asked.at(-1);
		assert.equal(JSON.stringify([args, env ?? {}]).includes("secret"), false);
		assert.equal(job?.parts[0].text ?? read, platform === "darwin" ? `secret $(whoami) "quoted" [ [rate 10]]` : text);
		if (platform === "darwin") assert.equal(args[args.indexOf("-r") + 1], "263");
		else assert.equal(job.parts[0].rate, 1.5);
	}
	assert.deepEqual(await leftovers(), []);
});

test("wrong input is refused before anything is started", async () => {
	const { speech, asked } = pretend({ platform: "win32", voices: WINDOWS_VOICES });
	const refuse = (options, message) => assert.rejects(speech.speakAll({ texts: ["Hello"], ...options }), message);
	await refuse({ texts: [] }, /Type the text/);
	await refuse({ texts: "Hello" }, /Type the text/);
	await refuse({ texts: ["Hello", " \n\u0007"] }, /Type the text/);
	await refuse({ texts: [{ toString: () => "x" }] }, /Type the text/);
	await refuse({ texts: ["x".repeat(MAX_CHARACTERS + 1)] }, /too long/);
	await refuse({ texts: Array(MAX_TEXTS + 1).fill("x") }, /too many/i);
	await refuse({ rate: 9 }, /speed/);
	await refuse({ rate: "1; calc" }, /speed/);
	await refuse({ rate: Number.NaN }, /speed/);
	await refuse({ rates: [1, 1] }, /speed/);
	await refuse({ rates: ["$(calc)"] }, /speed/);
	await refuse({ voiceId: 7 }, /Pick a voice/);
	assert.equal(asked.length, 0);
	await refuse({ voiceId: "-o /etc/passwd" }, /not on this computer/);
	assert.ok(asked.every(({ env }) => env === undefined));
});

test("cleans up after a voice that fails, and says so plainly", async () => {
	const { speech } = pretend({
		platform: "win32",
		voices: WINDOWS_VOICES,
		onRun: () => {
			throw new Error("The program ended with 1: at line:3");
		},
	});
	await assert.rejects(speech.speakAll({ texts: ["Hello"] }), /The voice stopped before it was done/);
	assert.deepEqual(await leftovers(), []);
});

test("reads one thing at a time, and can be stopped", async () => {
	const { speech } = pretend({
		platform: "win32",
		voices: WINDOWS_VOICES,
		onRun: ({ signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason))),
	});
	const first = speech.speakAll({ texts: ["Hello"] });
	first.catch(() => {});
	await assert.rejects(speech.speakAll({ texts: ["Again"] }), /being read already/);
	await new Promise((resolve) => setTimeout(resolve, 50));
	speech.stop();
	await assert.rejects(first);
	assert.deepEqual(await leftovers(), []);
});

test("other systems are told where it works", async () => {
	await assert.rejects(createSpeech({ platform: "linux" }).listVoices(), /Windows and Mac/);
});

test("the page gets an answer it can show, whatever it sends", async () => {
	const { speech } = pretend({ platform: "win32", voices: WINDOWS_VOICES });
	const host = createSpeechHost({ speech, sendProgress: () => {} });
	assert.deepEqual((await host.voices()).voices.map(({ id }) => id), ["one"]);
	assert.equal(String((await host.speak({ texts: ["Hello"] })).sounds[0]), "sound");
	for (const job of [undefined, null, "Hello", 5, {}, { texts: null }]) assert.match((await host.speak(job)).problem, /Type the text/);
	const slow = pretend({ platform: "darwin", voices: MAC_VOICES, onRun: ({ signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new SpeechStoppedError()))) });
	const slowHost = createSpeechHost({ speech: slow.speech, sendProgress: () => {} });
	const reading = slowHost.speak({ texts: ["Hello"] });
	await new Promise((resolve) => setTimeout(resolve, 50));
	slowHost.stop();
	assert.deepEqual(await reading, { isStopped: true });
});
