import { afterAll, afterEach, describe, expect, spyOn, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { openProject, s, seconds, sound, text, timeline, video } from "@/script-edit/__tests__/open-project";
import { storageService } from "@/services/storage/service";
import type { AudioElement } from "@/timeline";
import { listVoices, readTextAloud, readTitlesAloud, speakText } from "../actions";
import { SpeechView } from "../components/speech-view";
import { speedsFor, startsFor } from "../fit";
import type { SpeechHost, SpeechJob } from "../host";
import { groupVoices, pickVoice } from "../voices";
import { joinSounds, readWave, secondsOf, trimSilence, writeWave } from "../wave";

const RATE = 16000;
/** Something loud for a while, with silence around it. */
function tone({ length, before = 0, after = 0 }: { length: number; before?: number; after?: number }) {
	const samples = new Int16Array(Math.round((before + length + after) * RATE));
	samples.fill(8000, Math.round(before * RATE), Math.round((before + length) * RATE));
	return { sampleRate: RATE, samples };
}

/** A computer that takes 0.1 s for each letter, less when it goes faster. */
function computer({ perLetter = 0.1 }: { perLetter?: number } = {}) {
	const jobs: SpeechJob[] = [];
	const host: SpeechHost = {
		voices: async () => ({ voices: [{ id: "one", name: "One", language: "en-US" }] }),
		speak: async (job) => {
			jobs.push(job);
			return {
				sounds: job.texts.map((said, index) => {
					const letters = said.replace(/[^a-z]/gi, "").length;
					return writeWave(letters === 0 ? { sampleRate: RATE, samples: new Int16Array(4000) } : tone({ length: (letters * perLetter) / (job.rates?.[index] ?? 1), before: 0.2, after: 0.5 }));
				}),
			};
		},
		stop: async () => {},
		onProgress: () => () => {},
	};
	return { host, jobs };
}

const saving = spyOn(storageService, "saveMediaAsset").mockResolvedValue(undefined);
afterEach(() => saving.mockClear());
afterAll(() => saving.mockRestore());

const clipsOf = (editor: ReturnType<typeof openProject>) => editor.scenes.getActiveScene().tracks.audio.map(({ elements }) => elements);
const near = (value: number) => Math.round(value * 100) / 100;
const placesOf = (elements: readonly AudioElement[]) => elements.map(({ startTime, duration }) => [near(seconds(startTime)), near(seconds(duration))]);

describe("wave files", () => {
	test("come back as they were written", () => {
		const { samples, sampleRate } = readWave(writeWave({ sampleRate: 22050, samples: Int16Array.from([1, -2, 32767, -32768]) }));
		expect([...samples]).toEqual([1, -2, 32767, -32768]);
		expect(sampleRate).toBe(22050);
	});

	test("are read with other parts in them, two channels, a wrong length and an odd place in memory", () => {
		const plain = writeWave({ sampleRate: 8000, samples: Int16Array.from([10, 99, 20, 99]) });
		const list = [76, 73, 83, 84, 3, 0, 0, 0, 1, 2, 3, 0];
		const bytes = Uint8Array.from([0, ...plain.slice(0, 36), ...list, ...plain.slice(36)]).subarray(1);
		const view = new DataView(bytes.buffer, 1);
		view.setUint16(22, 2, true);
		view.setUint32(36 + list.length + 4, 0xffffffff, true);
		expect([...readWave(bytes).samples]).toEqual([10, 20]);
	});

	test("anything else is refused", () => {
		for (const bytes of [new Uint8Array(0), new Uint8Array(100), writeWave(tone({ length: 0.1 })).slice(0, 30)]) expect(() => readWave(bytes)).toThrow("can't be used");
	});

	test("lose the silence around the words, but not within", () => {
		const { samples } = tone({ length: 1, before: 0.5, after: 1 });
		samples.fill(0, 10000, 14000);
		expect(secondsOf(trimSilence({ sampleRate: RATE, samples }) ?? tone({ length: 0 }))).toBeCloseTo(1.1, 3);
		expect(trimSilence({ sampleRate: RATE, samples: new Int16Array(500) })).toBeNull();
	});

	test("are joined with quiet between them", () => {
		const { sound: joined, starts } = joinSounds([tone({ length: 1 }), tone({ length: 2 })]);
		expect(starts).toEqual([0, 1.5]);
		expect(secondsOf(joined)).toBe(3.5);
	});
});

describe("fitting", () => {
	test("only what is too long gets faster, and never too fast", () => {
		const lines = [{ start: 0, seconds: 1.9 }, { start: 2, seconds: 2.4 }, { start: 4, seconds: 9 }, { start: 6, seconds: 5 }, { start: 6.1, seconds: 50 }];
		const speeds = speedsFor({ lines, rate: 1 });
		expect(speeds).toEqual([1, 1.248, 1.5, 1, 1]);
		expect(speedsFor({ lines, rate: 1.6 })[2]).toBe(2);
	});

	test("lines wait for each other and catch up in a pause", () => {
		expect(startsFor({ lines: [{ start: 1, seconds: 3 }, { start: 2, seconds: 1 }, { start: 8, seconds: 1 }] })).toEqual([1, 4, 8]);
	});
});

describe("voices", () => {
	const voices = [
		{ id: "a", name: "Anna", language: "de-DE" },
		{ id: "b", name: "Brian", language: "en-GB" },
		{ id: "c", name: "Zira", language: "en-US" },
	];
	test("the picked one, or one for the language of the computer", () => {
		expect(pickVoice({ voices, voiceId: "a", language: "en" })?.id).toBe("a");
		expect(pickVoice({ voices, voiceId: "gone", language: "en" })?.id).toBe("b");
		expect(pickVoice({ voices, voiceId: null, language: "fi" })?.id).toBe("a");
		expect(pickVoice({ voices: [], voiceId: null, language: "fi" })).toBeNull();
	});
	test("are grouped by language, the own one first", () => {
		expect(groupVoices({ voices, first: "en" }).map(({ language }) => language)).toEqual(["American English", "British English", "German (Germany)"]);
	});
});

describe("reading a text", () => {
	test("puts it at the playhead, on a track of its own, in one step", async () => {
		const editor = openProject({ tracks: timeline({ main: [video("a", 0, 9)], sounds: [sound("song", 0, 9)] }) });
		editor.playback.seek({ time: s(2) });
		const { host, jobs } = computer();
		const { seconds: length } = await readTextAloud({ editor, text: "Hello  there,\nyou", voiceId: "one", rate: 1.25, host });
		expect(jobs).toEqual([{ texts: ["Hello  there,\nyou"], voiceId: "one", rates: [1.25] }]);
		const [music, [clip]] = clipsOf(editor);
		expect(music).toHaveLength(1);
		expect(clip.name).toBe("Hello there, you");
		expect(placesOf([clip])).toEqual([[2, near(length)]]);
		expect(near(length)).toBe(1.14);
		expect(clip.trimStart + clip.duration + clip.trimEnd).toBe(Number(clip.sourceDuration));
		expect(editor.media.getAssets().at(-1)?.name).toBe("Read aloud 1.wav");
		expect(editor.selection.getSelectedElements()).toHaveLength(1);
		editor.command.undo();
		expect(clipsOf(editor)).toHaveLength(1);
		expect(editor.command.canUndo()).toBe(false);
	});

	test("the next one goes on the same track, if there is room", async () => {
		const editor = openProject({ tracks: timeline({ main: [video("a", 0, 9)] }) });
		const { host } = computer();
		await readTextAloud({ editor, text: "Hello", at: 0, host });
		await readTextAloud({ editor, text: "Hello", at: 3, host });
		await readTextAloud({ editor, text: "Hello", at: 3.2, host });
		expect(clipsOf(editor).map(placesOf)).toEqual([[[0, 0.6], [3, 0.6]], [[3.2, 0.6]]]);
	});

	test("not on a muted or locked track", async () => {
		const { host } = computer();
		for (const change of [{ muted: true }, { locked: true }]) {
			const editor = openProject({ tracks: timeline({ main: [video("a", 0, 9)] }) });
			await readTextAloud({ editor, text: "Hello", at: 0, host });
			const { tracks } = editor.scenes.getActiveScene();
			editor.timeline.updateTracks({ ...tracks, audio: tracks.audio.map((track) => ({ ...track, ...change })) });
			await readTextAloud({ editor, text: "Hello", at: 3, host });
			expect(clipsOf(editor).map(({ length }) => length)).toEqual([1, 1]);
		}
	});

	test("says what to do when it can't", async () => {
		const editor = openProject({ tracks: timeline({}) });
		const { host } = computer();
		await expect(speakText({ text: " ", host })).rejects.toThrow("Type the text");
		await expect(speakText({ text: "日本語", host })).rejects.toThrow("Try a voice for its language");
		await expect(speakText({ text: "Hi", host: null })).rejects.toThrow("desktop app");
		await expect(listVoices({ host: null })).rejects.toThrow("desktop app");
		await expect(speakText({ text: "Hi", host: { ...host, speak: async () => ({ problem: "Pick a voice." }) } })).rejects.toThrow("Pick a voice.");
		await expect(readTitlesAloud({ editor, host })).rejects.toThrow("Select one on the timeline");
	});

	test("stops when asked, and adds nothing", async () => {
		const editor = openProject({ tracks: timeline({ main: [video("a", 0, 9)] }) });
		const stop = new AbortController();
		let stopped = 0;
		const host: SpeechHost = {
			...computer().host,
			speak: async () => {
				stop.abort();
				return { isStopped: true };
			},
			stop: async () => {
				stopped++;
			},
		};
		await expect(readTextAloud({ editor, text: "Hello", signal: stop.signal, host })).rejects.toThrow("stopped");
		expect(stopped).toBe(1);
		expect(editor.media.getAssets()).toHaveLength(2);
		expect(editor.command.canUndo()).toBe(false);
	});

	test("adds nothing to another project that was opened meanwhile", async () => {
		const editor = openProject({ tracks: timeline({}) });
		const { host } = computer();
		const project = editor.project.getActive();
		const slow: SpeechHost = {
			...host,
			speak: async (job) => {
				editor.project.setActiveProject({ project: { ...project, metadata: { ...project.metadata, id: "other" } } });
				return host.speak(job);
			},
		};
		await expect(readTextAloud({ editor, text: "Hello", host: slow })).rejects.toThrow("closed");
		expect(saving).not.toHaveBeenCalled();
	});
});

describe("reading captions", () => {
	const caption = (index: number, start: number, content: string) => ({ ...text(`c${index}`, start, 1, { content }), name: `Caption ${index}` });
	const titles = [caption(1, 1, "Hello\nthere"), caption(2, 3, "This one is far too long"), caption(3, 4, "Right"), text("title", 0, 1, { content: "My title" })];

	test("gives each its own clip at its time, from one file, in one step", async () => {
		const editor = openProject({ tracks: timeline({ main: [video("a", 0, 9)], titles }) });
		const { host, jobs } = computer();
		const result = await readTitlesAloud({ editor, host });
		expect(jobs.map(({ texts }) => texts)).toEqual([["Hello there", "This one is far too long", "Right"], ["This one is far too long"]]);
		expect(jobs[1].rates).toEqual([1.5]);
		expect(result).toMatchObject({ faster: 1, late: 1, silent: 0 });
		const [clips] = clipsOf(editor);
		// 19 letters at one and a half times the speed, then the last one as soon as that is done.
		expect(placesOf(clips)).toEqual([[1, 1.1], [3, 1.37], [4.37, 0.6]]);
		for (const [index, clip] of clips.slice(1).entries()) expect(clip.startTime).toBeGreaterThanOrEqual(clips[index].startTime + clips[index].duration);
		expect(new Set(clips.map((clip) => clip.sourceType === "upload" && clip.mediaId)).size).toBe(1);
		expect(saving).toHaveBeenCalledTimes(1);
		editor.command.undo();
		expect(clipsOf(editor)).toEqual([]);
		expect(editor.command.canUndo()).toBe(false);
	});

	test("only the selected ones, titles too", async () => {
		const editor = openProject({ tracks: timeline({ main: [video("a", 0, 9)], titles }) });
		editor.selection.setSelectedElements({ elements: [{ trackId: "titles", elementId: "title" }, { trackId: "main", elementId: "a" }] });
		await readTitlesAloud({ editor, host: computer().host });
		expect(clipsOf(editor)[0].map(({ name }) => name)).toEqual(["My title"]);
	});

	test("leaves out what the voice can't read", async () => {
		const editor = openProject({ tracks: timeline({ titles: [caption(1, 0, "Hello"), caption(2, 2, "日本語"), caption(3, 4, "...")] }) });
		const { clips, silent } = await readTitlesAloud({ editor, host: computer().host });
		expect([clips.length, silent]).toEqual([1, 1]);
	});

	test("the clips play the right part of the file", async () => {
		const editor = openProject({ tracks: timeline({ titles }) });
		await readTitlesAloud({ editor, host: computer({ perLetter: 0.02 }).host });
		const file = editor.media.getAssets().at(-1)?.file;
		const { samples } = readWave(new Uint8Array((await file?.arrayBuffer()) ?? new ArrayBuffer(0)));
		for (const { trimStart, duration } of clipsOf(editor)[0]) {
			const from = Math.round(seconds(trimStart) * RATE);
			const to = Math.round(seconds(trimStart + duration) * RATE);
			expect(samples[from + Math.round(0.03 * RATE)]).toBe(8000);
			expect(samples[Math.min(samples.length - 1, to + 10)]).toBe(0);
			expect(samples[Math.max(0, from - 10)]).toBe(0);
		}
	});
});

test("the panel says what it needs and offers what there is to read", () => {
	const read = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
	openProject({ tracks: timeline({ titles: [{ ...text("c", 0, 1, { content: "Hello" }), name: "Caption 1" }] }) });
	const page = renderToStaticMarkup(<SpeechView />);
	expect(read(page)).toContain("Read the caption aloud");
	expect(page).toContain('aria-label="Text to read aloud"');
	openProject({ tracks: timeline({}) });
	expect(read(renderToStaticMarkup(<SpeechView />))).toContain("Select a title or caption");
});
