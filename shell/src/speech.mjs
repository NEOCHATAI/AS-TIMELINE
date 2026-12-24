// Reads text aloud with the voices the computer already has, into wave files.
// The text is only ever data: it goes through a file of its own, never into a
// command line or a script.
import { spawn } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/** For everything that is read in one go: about 20 minutes of talking. */
export const MAX_CHARACTERS = 20_000;
export const MAX_TEXTS = 500;
export const RATES = { min: 0.5, max: 2 };

const START_MS = 30_000;
/** Even a slow computer speaks many times faster than a person. */
const MS_PER_CHARACTER = 15;
const NORMAL_WORDS_PER_MINUTE = 175;

const POWERSHELL = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const SAY = "/usr/bin/say";

// Windows has two sets of voices: the newer ones (OneCore) and the ones other
// programs install (SAPI). Both scripts are fixed. What changes comes from the job file.
const WINDOWS_COMMON = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$hasNew = $false
try {
	[void][Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime]
	$new = @([Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices)
	$hasNew = $new.Count -gt 0
} catch { $new = @() }
`;

const WINDOWS_VOICES = `${WINDOWS_COMMON}
$found = @($new | ForEach-Object { @{ id = $_.Id; name = $_.DisplayName; language = $_.Language; gender = [string]$_.Gender } })
try {
	Add-Type -AssemblyName System.Speech
	$known = @($new | ForEach-Object { $_.DisplayName })
	$old = New-Object System.Speech.Synthesis.SpeechSynthesizer
	foreach ($voice in $old.GetInstalledVoices()) {
		$info = $voice.VoiceInfo
		if (-not $voice.Enabled -or $known -contains ($info.Name -replace ' Desktop$', '')) { continue }
		$found += @{ id = 'sapi:' + $info.Name; name = $info.Name; language = $info.Culture.Name; gender = [string]$info.Gender }
	}
	$old.Dispose()
} catch { if (-not $hasNew) { throw } }
$bytes = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -Compress -InputObject @($found)))
$out = [Console]::OpenStandardOutput()
$out.Write($bytes, 0, $bytes.Length)
$out.Flush()
`;

const WINDOWS_SPEAK = `${WINDOWS_COMMON}
$job = ConvertFrom-Json ([IO.File]::ReadAllText($env:AS_TIMELINE_SPEECH_JOB, [Text.Encoding]::UTF8))
if ($job.voiceId.StartsWith('sapi:')) {
	Add-Type -AssemblyName System.Speech
	$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
	$voice.SelectVoice($job.voiceId.Substring(5))
	foreach ($part in $job.parts) {
		$voice.Rate = [int][Math]::Round(10 * [Math]::Log($part.rate) / [Math]::Log(3))
		$voice.SetOutputToWaveFile($part.file)
		$voice.Speak([string]$part.text)
		$voice.SetOutputToNull()
		[Console]::Out.WriteLine('done')
	}
	$voice.Dispose()
	exit 0
}
$chosen = $new | Where-Object { $_.Id -eq $job.voiceId } | Select-Object -First 1
if (-not $chosen) { throw 'No such voice' }
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
	$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
} | Select-Object -First 1
$toTask = $asTask.MakeGenericMethod([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
$voice = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
$voice.Voice = $chosen
# Windows adds a long pause at the end; older versions can't leave it out.
try { $voice.Options.AppendedSilence = 1 } catch { }
foreach ($part in $job.parts) {
	$voice.Options.SpeakingRate = [double]$part.rate
	$task = $toTask.Invoke($null, @($voice.SynthesizeTextToStreamAsync([string]$part.text)))
	$stream = $task.GetAwaiter().GetResult()
	$sound = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
	$file = [IO.File]::Create($part.file)
	try { $sound.CopyTo($file) } finally { $file.Dispose(); $sound.Dispose(); $stream.Dispose() }
	[Console]::Out.WriteLine('done')
}
$voice.Dispose()
`;

export class SpeechStoppedError extends Error {
	constructor() {
		super("Reading aloud was stopped.");
		this.name = "SpeechStoppedError";
	}
}

/** Runs one of the two programs, and gives back what it printed. */
export function runProgram({ file, args, env, timeoutMs, signal, onLine }) {
	return new Promise((resolve, reject) => {
		const child = spawn(file, args, { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, shell: false });
		const chunks = [];
		let problem = "";
		let reason = null;
		const end = (error) => {
			reason ??= error;
			child.kill();
		};
		const stop = () => end(new SpeechStoppedError());
		const timer = setTimeout(() => end(new Error("Reading aloud took too long. Try a shorter text.")), timeoutMs);
		signal?.addEventListener("abort", stop);
		if (signal?.aborted) stop();
		child.stdout.on("data", (chunk) => {
			chunks.push(chunk);
			if (onLine) for (const byte of chunk) if (byte === 10) onLine();
		});
		child.stderr.on("data", (chunk) => {
			problem = (problem + chunk).slice(0, 2000);
		});
		const finish = (error) => {
			clearTimeout(timer);
			signal?.removeEventListener("abort", stop);
			if (reason ?? error) reject(reason ?? error);
			else resolve(Buffer.concat(chunks).toString("utf8"));
		};
		child.on("error", finish);
		child.on("close", (code) => finish(code === 0 ? null : new Error(`The program ended with ${code}: ${problem.trim()}`)));
	});
}

const powershell = (script) => ({ file: POWERSHELL, args: ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script] });

const GENDERS = { male: "male", female: "female" };

function readWindowsVoices(output) {
	return JSON.parse(output).map(({ id, name, language, gender }) => ({ id, name, language, gender: GENDERS[String(gender).toLowerCase()] }));
}

/** `say -v ?` prints a voice per line: "Name (more)    en_US    # An example sentence." */
export function readMacVoices(output) {
	return output.split("\n").flatMap((line) => {
		const [, name, language] = /^(\S.*?)\s+([a-z]{2,3}(?:[_-][A-Za-z0-9]+)+)\s+#/.exec(line) ?? [];
		return name ? [{ id: name, name, language: language.replaceAll("_", "-") }] : [];
	});
}

function checkText(text) {
	if (typeof text !== "string") throw new Error("Type the text to read aloud.");
	// Half an emoji and control characters are no text, and some voices stop at them.
	// biome-ignore lint/suspicious/noControlCharactersInRegex: these are the ones to take out
	const clean = text.toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffd]/g, "").trim();
	if (!clean) throw new Error("Type the text to read aloud.");
	return clean;
}

function checkJob({ texts, voiceId, rate = 1, rates }) {
	if (!Array.isArray(texts) || texts.length === 0) throw new Error("Type the text to read aloud.");
	if (texts.length > MAX_TEXTS) throw new Error(`Those are too many texts at once. Use up to ${MAX_TEXTS}.`);
	const clean = texts.map(checkText);
	if (clean.reduce((sum, { length }) => sum + length, 0) > MAX_CHARACTERS) {
		throw new Error(`That is too long to read in one go. Use up to ${MAX_CHARACTERS.toLocaleString("en")} characters at a time.`);
	}
	const speeds = rates ?? texts.map(() => rate);
	const isSpeed = (value) => typeof value === "number" && value >= RATES.min && value <= RATES.max;
	if (!Array.isArray(speeds) || speeds.length !== texts.length || !speeds.every(isSpeed)) throw new Error(`The speed has to be between ${RATES.min} and ${RATES.max}.`);
	if (voiceId !== undefined && typeof voiceId !== "string") throw new Error("Pick a voice.");
	return { texts: clean, voiceId, rates: speeds };
}

export function createSpeech({ platform = process.platform, run = runProgram, tempRoot = tmpdir() } = {}) {
	let voices = null;
	let current = null;

	async function readVoices() {
		if (platform === "win32") return readWindowsVoices(await run({ ...powershell(WINDOWS_VOICES), timeoutMs: START_MS }));
		if (platform === "darwin") return readMacVoices(await run({ file: SAY, args: ["-v", "?"], timeoutMs: START_MS }));
		throw new Error("Reading aloud works on Windows and Mac.");
	}

	/** The voices of this computer. Asked once, unless `isFresh`. */
	function listVoices({ isFresh = false } = {}) {
		if (isFresh) voices = null;
		voices ??= readVoices().catch((error) => {
			voices = null;
			throw error;
		});
		return voices;
	}

	async function findVoice(voiceId) {
		const known = await listVoices();
		if (known.length === 0) throw new Error("This computer has no voices. Add one in its speech settings.");
		if (voiceId === undefined) return known[0].id;
		// Only names the computer gave us are handed on to it.
		const isKnown = (list) => list.some(({ id }) => id === voiceId);
		if (!isKnown(known) && !isKnown(await listVoices({ isFresh: true }))) throw new Error("That voice is not on this computer. Pick another one.");
		return voiceId;
	}

	async function writeWindows({ texts, files, voiceId, rates, folder, signal, onDone }) {
		const job = path.join(folder, "job.json");
		await writeFile(job, JSON.stringify({ voiceId, parts: texts.map((text, index) => ({ text, rate: rates[index], file: files[index] })) }));
		await run({ ...powershell(WINDOWS_SPEAK), env: { AS_TIMELINE_SPEECH_JOB: job }, timeoutMs: START_MS + texts.join("").length * MS_PER_CHARACTER, signal, onLine: onDone });
	}

	async function writeMac({ texts, files, voiceId, rates, folder, signal, onDone }) {
		const source = path.join(folder, "text.txt");
		for (const [index, text] of texts.entries()) {
			// "[[" would start a command to the voice itself, such as another speed.
			await writeFile(source, text.replaceAll("[[", "[ ["));
			const args = ["-v", voiceId, "-r", String(Math.round(NORMAL_WORDS_PER_MINUTE * rates[index])), "-f", source, "-o", files[index], "--file-format=WAVE", "--data-format=LEI16@24000"];
			await run({ file: SAY, args, timeoutMs: START_MS + text.length * MS_PER_CHARACTER, signal });
			onDone();
		}
	}

	/** Reads some texts with one voice. `use` gets the wave files, which are gone afterwards. */
	async function make({ onProgress = () => {}, ...job }, use) {
		const { texts, voiceId: wish, rates } = checkJob(job);
		if (current) throw new Error("Something is being read already. Wait for it, or stop it.");
		const stop = new AbortController();
		current = stop;
		let folder = null;
		try {
			const voiceId = await findVoice(wish);
			if (stop.signal.aborted) throw new SpeechStoppedError();
			folder = await mkdtemp(path.join(tempRoot, "as-timeline-speech-"));
			const files = texts.map((_, index) => path.join(folder, `${index}.wav`));
			let done = 0;
			const onDone = () => onProgress(Math.min(1, ++done / texts.length));
			const write = platform === "win32" ? writeWindows : writeMac;
			await write({ texts, files, voiceId, rates, folder, signal: stop.signal, onDone });
			return await use(files);
		} catch (error) {
			if (error instanceof SpeechStoppedError || !/^The program ended|ENOENT/.test(error.message)) throw error;
			throw new Error("The voice stopped before it was done. Try another voice.", { cause: error });
		} finally {
			if (current === stop) current = null;
			if (folder) await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
		}
	}

	return {
		listVoices,
		/** One text into one wave file. */
		speak: ({ text, voiceId, rate, outFile }) => make({ texts: [text], voiceId, rate }, ([file]) => copyFile(file, outFile)),
		/** Some texts, each as the bytes of a wave file. Much quicker than one by one. `rates` gives each its own speed. */
		speakAll: ({ texts, voiceId, rate, rates, onProgress }) => make({ texts, voiceId, rate, rates, onProgress }, (files) => Promise.all(files.map((file) => readFile(file)))),
		stop: () => current?.abort(),
	};
}

const speech = createSpeech();
export const { listVoices, speak } = speech;

/**
 * What the page may ask for. It never throws: an error that crosses over to the
 * page loses its words on the way, so what went wrong is part of the answer.
 */
export function createSpeechHost({ sendProgress, speech: own = speech }) {
	const answer = async (run) => {
		try {
			return await run();
		} catch (error) {
			if (error instanceof SpeechStoppedError) return { isStopped: true };
			return { problem: error instanceof Error ? error.message : "Reading aloud didn't work." };
		}
	};
	return {
		voices: () => answer(async () => ({ voices: await own.listVoices() })),
		speak: (job) =>
			answer(async () => {
				const { texts, voiceId, rates } = typeof job === "object" && job !== null ? job : {};
				return { sounds: await own.speakAll({ texts, voiceId, rates, onProgress: sendProgress }) };
			}),
		stop: () => own.stop(),
	};
}
